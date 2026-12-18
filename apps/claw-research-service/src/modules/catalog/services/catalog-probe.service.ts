import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { type ResearchCatalogSource, ResearchProbeVerdict } from '../../../generated/prisma';
import {
  CATALOG_PROBE_REASON_MAX_LENGTH,
  CATALOG_PROBE_VANTAGE,
} from '../constants/catalog.constants';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogFetchFailure } from '../enums/catalog-fetch-failure.enum';
import { CatalogReaderManager } from '../managers/catalog-reader.manager';
import { CatalogProbeRepository } from '../repositories/catalog-probe.repository';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { isReadVerdict, verdictOfRead } from '../utilities/catalog-verdict.utility';
import { CatalogAdminService } from './catalog-admin.service';
import { CatalogAuditService } from './catalog-audit.service';
import { CatalogFetcherService } from './catalog-fetcher.service';
import { CatalogSettingsService } from './catalog-settings.service';
import type { CatalogReaderRun } from '../types/catalog-reader.types';
import type {
  CatalogProbeOutcome,
  CatalogProbeSave,
  CatalogReadAttempt,
} from '../types/catalog.types';

/**
 * "Probe now" for one catalogue site, through the product's own fetch path (robots.txt, SSRF, size cap, domain
 * policy): the protocol readers try the site and the verdict, the route and a working feed are saved on its row with
 * one probe row per request. Public pages only; a refusal by the site is a recorded result, not an error.
 */
@Injectable()
export class CatalogProbeService {
  constructor(
    private readonly admin: CatalogAdminService,
    private readonly sources: CatalogSourceRepository,
    private readonly probes: CatalogProbeRepository,
    private readonly reader: CatalogReaderManager,
    private readonly fetcher: CatalogFetcherService,
    private readonly settings: CatalogSettingsService,
    private readonly audit: CatalogAuditService,
  ) {}

  /** `audited` is false inside a catalogue-wide run, which writes one audit line for the whole run instead of one per site. */
  async probeNow(id: string, actorId: string, audited = true): Promise<CatalogProbeOutcome> {
    const source = await this.admin.loadOrThrow(id);
    const started = Date.now();
    const failures = new Map<string, CatalogFetchFailure>();
    const run = await this.reader.read(
      {
        domain: source.domain,
        homeUrl: source.homeUrl,
        feedUrl: source.feedUrl,
        isForum: source.sourceType === 'FORUM',
      },
      this.fetcher.forUser(actorId, failures),
      this.settings.readLimits(),
    );
    const verdict = verdictOfRead(run.result, run.attempts, failures.get(source.homeUrl));
    const outcome = this.outcomeOf(source.domain, verdict, run, started);
    await this.save(source, run.attempts, failures, {
      verdict,
      route: outcome.route,
      feedUrl: outcome.feedUrl,
    });
    if (audited) {
      this.audit.record(CatalogAuditAction.PROBE, actorId, 'Catalogue source probed', {
        domain: source.domain,
        verdict,
      });
    }
    return outcome;
  }

  private outcomeOf(
    domain: string,
    verdict: ResearchProbeVerdict,
    run: CatalogReaderRun,
    started: number,
  ): CatalogProbeOutcome {
    return {
      domain,
      verdict,
      route: run.result?.route ?? null,
      protocol: run.result?.protocol ?? null,
      feedUrl: run.result?.feedUrl ?? null,
      itemCount: run.result?.items.length ?? 0,
      attempts: run.attempts,
      latencyMs: Date.now() - started,
    };
  }

  private async save(
    source: ResearchCatalogSource,
    attempts: readonly CatalogReadAttempt[],
    failures: ReadonlyMap<string, CatalogFetchFailure>,
    outcome: CatalogProbeSave,
  ): Promise<void> {
    const runId = `probe-now:${randomUUID()}`;
    await this.probes.createMany(
      attempts.map((attempt) => ({
        sourceId: source.id,
        runId,
        url: attempt.url,
        method: attempt.protocol,
        vantage: CATALOG_PROBE_VANTAGE,
        verdict: attempt.ok ? outcome.verdict : this.failedVerdict(failures.get(attempt.url)),
        reason:
          (attempt.reason ?? failures.get(attempt.url) ?? null)?.slice(
            0,
            CATALOG_PROBE_REASON_MAX_LENGTH,
          ) ?? null,
      })),
    );
    await this.sources.recordProbe(source.id, {
      ...outcome,
      success: isReadVerdict(outcome.verdict),
      at: new Date(),
    });
  }

  private failedVerdict(failure: CatalogFetchFailure | undefined): ResearchProbeVerdict {
    return failure === CatalogFetchFailure.REFUSED
      ? ResearchProbeVerdict.BLOCKED
      : ResearchProbeVerdict.DEAD;
  }
}
