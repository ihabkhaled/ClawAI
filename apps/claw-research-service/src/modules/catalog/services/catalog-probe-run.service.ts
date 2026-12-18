import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Logger } from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { runOnJobBudget } from '../../../common/utilities/deep-job-budget-scope.utility';
import {
  type ResearchCatalogProbeRun,
  ResearchCatalogProbeRunKind,
  ResearchCatalogProbeRunStatus,
  type ResearchCatalogSource,
  ResearchProbeVerdict,
} from '../../../generated/prisma';
import {
  CATALOG_PROBE_MS_PER_SECOND,
  CATALOG_PROBE_RUN_ERROR_MAX_LENGTH,
  CATALOG_PROBE_RUN_HISTORY_TAKE,
  CATALOG_PROBE_RUN_LEASE_MARGIN_SECONDS,
  CATALOG_PROBE_SOURCE_USER,
} from '../constants/catalog.constants';
import type { StartCatalogProbeRunDto } from '../dto/catalog-probe-run.dto';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogProbeRunRepository } from '../repositories/catalog-probe-run.repository';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { isReadVerdict } from '../utilities/catalog-verdict.utility';
import { toProbeRunView } from '../utilities/catalog-view.utility';
import { CatalogAuditService } from './catalog-audit.service';
import { CatalogProbeService } from './catalog-probe.service';
import { CatalogSettingsService } from './catalog-settings.service';
import type { CatalogProbeRunLimits, CatalogProbeRunView } from '../types/catalog.types';

/**
 * The catalogue-wide probe: an administrator (or the nightly switch) queues a run, the worker takes it and visits the
 * oldest-probed sources a few at a time, through the same polite fetch path as "probe now" (robots.txt, per-site pacing,
 * SSRF checks, the admin block list). It is bounded three ways, all registry settings: sites at once, a pause between
 * batches and the most sites per run; one site never waits longer than its timeout. One run at a time. The DB lease lets
 * another worker resume a run whose worker died; a clean shutdown gives the lease back at once. Reads run on the run's
 * own budget, never on an administrator's page allowance.
 */
@Injectable()
export class CatalogProbeRunService {
  private readonly logger = new Logger(CatalogProbeRunService.name);
  private working = false;
  private stopping = false;

  constructor(
    private readonly runs: CatalogProbeRunRepository,
    private readonly sources: CatalogSourceRepository,
    private readonly probe: CatalogProbeService,
    private readonly settings: CatalogSettingsService,
    private readonly audit: CatalogAuditService,
  ) {}

  async start(dto: StartCatalogProbeRunDto, actorId: string): Promise<CatalogProbeRunView> {
    await this.assertNoActiveRun();
    const scope = { country: dto.country ?? null, type: dto.type ?? null };
    const total = Math.min(
      await this.sources.countProbeable(scope),
      this.settings.probeRunLimits().maxSources,
    );
    if (total === 0) {
      throw new BusinessException(
        'research.catalog.probe_run_empty',
        ResearchErrorCode.CONFIG_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    const run = await this.runs.create({
      kind: ResearchCatalogProbeRunKind.MANUAL,
      scopeCountry: scope.country,
      scopeType: scope.type,
      total,
      requestedBy: actorId,
    });
    this.audit.record(CatalogAuditAction.PROBE_RUN_START, actorId, 'Catalogue probe run queued', {
      runId: run.id,
      total,
      country: scope.country,
      type: scope.type,
    });
    return toProbeRunView(run);
  }

  async recent(): Promise<CatalogProbeRunView[]> {
    return (await this.runs.recent(CATALOG_PROBE_RUN_HISTORY_TAKE)).map(toProbeRunView);
  }

  async get(id: string): Promise<CatalogProbeRunView> {
    const run = await this.runs.findById(id);
    if (run === null) {
      throw new EntityNotFoundException('ProbeRun', id);
    }
    return toProbeRunView(run);
  }

  async cancel(id: string, actorId: string): Promise<CatalogProbeRunView> {
    const run = await this.runs.requestCancel(id);
    if (run === null) {
      throw new EntityNotFoundException('ProbeRun', id);
    }
    this.audit.record(CatalogAuditAction.PROBE_RUN_CANCEL, actorId, 'Catalogue probe run cancel', {
      runId: id,
    });
    return toProbeRunView(run);
  }

  /** Worker shutdown: stop after the current batch and give the lease back. */
  stop(): void {
    this.stopping = true;
  }

  /**
   * One worker tick: start tonight's run when the nightly switch says so, then take the oldest active run and work it.
   * Never throws and never overlaps itself; a tick that finds the worker busy does nothing.
   */
  async tick(now: Date = new Date()): Promise<void> {
    if (this.working || this.stopping) {
      return;
    }
    this.working = true;
    try {
      await this.startNightlyWhenDue(now);
      const run = await this.runs.findActive();
      if (run === null) {
        return;
      }
      const token = randomUUID();
      if (!(await this.runs.claim(run.id, token, now, this.leaseUntil(now)))) {
        return;
      }
      await this.work(run, token);
    } catch (error) {
      this.logger.warn(`research.catalog probe run tick failed: ${describeErrorForLog(error)}`);
    } finally {
      this.working = false;
    }
  }

  private async assertNoActiveRun(): Promise<void> {
    if ((await this.runs.findActive()) !== null) {
      throw new BusinessException(
        'research.catalog.probe_run_active',
        ResearchErrorCode.PROBE_RUN_ACTIVE,
        HttpStatus.CONFLICT,
      );
    }
  }

  /** At the nightly hour, once per UTC day, when the switch is on and nothing is running. Off by default. */
  private async startNightlyWhenDue(now: Date): Promise<void> {
    const nightly = this.settings.nightlyProbe();
    if (!nightly.enabled || now.getUTCHours() !== nightly.hourUtc) {
      return;
    }
    const dayKey = now.toISOString().slice(0, 10);
    if ((await this.runs.hasNightlyFor(dayKey)) || (await this.runs.findActive()) !== null) {
      return;
    }
    const total = Math.min(
      await this.sources.countProbeable({ country: null, type: null }),
      nightly.sources,
    );
    if (total === 0) {
      return;
    }
    try {
      const run = await this.runs.create({
        kind: ResearchCatalogProbeRunKind.NIGHTLY,
        dayKey,
        total,
      });
      this.audit.record(
        CatalogAuditAction.PROBE_RUN_START,
        null,
        'Nightly catalogue probe queued',
        {
          runId: run.id,
          total,
        },
      );
    } catch (error) {
      // The unique day key: another worker queued tonight's run first. Not an error.
      this.logger.debug(`research.catalog nightly probe not queued: ${describeErrorForLog(error)}`);
    }
  }

  private leaseUntil(now: Date): Date {
    const limits = this.settings.probeRunLimits();
    const seconds =
      limits.sourceTimeoutMs / CATALOG_PROBE_MS_PER_SECOND +
      limits.pauseMs / CATALOG_PROBE_MS_PER_SECOND +
      CATALOG_PROBE_RUN_LEASE_MARGIN_SECONDS;
    return new Date(now.getTime() + seconds * CATALOG_PROBE_MS_PER_SECOND);
  }

  /** Sites that did not answer at all are not asked again this run; returns the last such error. */
  private noteOutright(
    batch: { id: string }[],
    results: { error: string | null }[],
    failedOutright: string[],
  ): string | null {
    let last: string | null = null;
    for (const [index, result] of results.entries()) {
      const source = batch.at(index);
      if (result.error !== null && source !== undefined) {
        failedOutright.push(source.id);
        last = result.error;
      }
    }
    return last;
  }

  private async work(run: ResearchCatalogProbeRun, token: string): Promise<void> {
    const scope = { country: run.scopeCountry, type: run.scopeType };
    const failedOutright: string[] = [];
    let status: ResearchCatalogProbeRunStatus = ResearchCatalogProbeRunStatus.COMPLETED;
    let lastError: string | null = null;
    while (true) {
      if (this.stopping) {
        await this.runs.release(run.id, token);
        return;
      }
      const fresh = await this.runs.findById(run.id);
      if (fresh === null || fresh.leaseToken !== token) {
        return;
      }
      if (fresh.cancelRequested) {
        status = ResearchCatalogProbeRunStatus.CANCELLED;
        break;
      }
      const limits = this.settings.probeRunLimits();
      const remaining = fresh.total - fresh.done;
      // The run's own start is the boundary: a source probed since then counts as visited.
      const batch =
        remaining > 0
          ? await this.sources.nextForProbe(
              scope,
              fresh.createdAt,
              failedOutright,
              Math.min(limits.concurrency, remaining),
            )
          : [];
      if (batch.length === 0) {
        break;
      }
      const step = await this.runBatch(run, token, batch, limits, failedOutright);
      lastError = step.error ?? lastError;
      if (!step.kept) {
        return;
      }
      await this.pause(limits.pauseMs);
    }
    await this.finishRun(run, token, status, lastError);
  }

  /** Probes one batch, then records its progress; `kept` is false when this worker lost the run. */
  private async runBatch(
    run: ResearchCatalogProbeRun,
    token: string,
    batch: ResearchCatalogSource[],
    limits: CatalogProbeRunLimits,
    failedOutright: string[],
  ): Promise<{ kept: boolean; error: string | null }> {
    const results = await Promise.all(
      batch.map((source) => this.probeOne(source, run.requestedBy, limits)),
    );
    const error = this.noteOutright(batch, results, failedOutright);
    const kept = await this.runs.addProgress(
      run.id,
      token,
      {
        done: results.length,
        readable: results.filter((result) => result.readable).length,
        failed: results.filter((result) => !result.readable).length,
      },
      this.leaseUntil(new Date()),
    );
    return { kept, error };
  }

  private async finishRun(
    run: ResearchCatalogProbeRun,
    token: string,
    status: ResearchCatalogProbeRunStatus,
    lastError: string | null,
  ): Promise<void> {
    await this.runs.finish(run.id, token, status, lastError);
    this.audit.record(
      CatalogAuditAction.PROBE_RUN_END,
      run.requestedBy,
      'Catalogue probe run ended',
      { runId: run.id, status },
    );
  }

  /** One site, on the run's budget, never longer than its timeout. A failure is a recorded result, never a thrown one. */
  private async probeOne(
    source: ResearchCatalogSource,
    requestedBy: string | null,
    limits: CatalogProbeRunLimits,
  ): Promise<{ readable: boolean; error: string | null }> {
    const user = requestedBy ?? CATALOG_PROBE_SOURCE_USER;
    let timer: NodeJS.Timeout | undefined;
    try {
      const outcome = await Promise.race([
        runOnJobBudget(user, () => this.probe.probeNow(source.id, user, false)),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error('probe timed out'));
          }, limits.sourceTimeoutMs);
        }),
      ]);
      return { readable: isReadVerdict(outcome.verdict), error: null };
    } catch (error) {
      await this.markUnanswered(source.id);
      return {
        readable: false,
        error: describeErrorForLog(error).slice(0, CATALOG_PROBE_RUN_ERROR_MAX_LENGTH),
      };
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  /** A site that never answered still moves its "last probed" date, so the next batch is a different site. */
  private async markUnanswered(sourceId: string): Promise<void> {
    try {
      await this.sources.recordProbe(sourceId, {
        verdict: ResearchProbeVerdict.DEAD,
        route: null,
        feedUrl: null,
        success: false,
        at: new Date(),
      });
    } catch (error) {
      this.logger.warn(`research.catalog probe mark failed: ${describeErrorForLog(error)}`);
    }
  }

  private pause(ms: number): Promise<void> {
    if (ms <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      timer.unref();
    });
  }
}
