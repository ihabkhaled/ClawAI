import { Injectable, Logger, Optional } from '@nestjs/common';

import { PlatformContentService } from '../../platform-content/services/platform-content.service';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { FetchPurpose } from '../../fetch/enums/fetch-purpose.enum';
import { FetchStrategyKind, type ResearchJob } from '../../../generated/prisma';
import { FetchService } from '../../fetch/services/fetch.service';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { totalsOf } from '../../governance/utilities/spend-cost.utility';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { runFetchBatch } from '../../research/utilities/fetch-batch.utility';
import { DEEP_PERCENT } from '../constants/deep-discovery.constants';
import { DEEP_PAGES_FINISH_FACTOR } from '../constants/deep-research.constants';
import { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';
import { capOfWave, shareOfBudget } from '../utilities/deep-job-budget-share.utility';
import {
  isUnpaidLinkRead,
  type PlatformLinkRead,
  readPlatformLink,
} from '../utilities/deep-job-platform-link.utility';
import { sleepFor } from '../utilities/deep-job-sleep.utility';
import { renewSliceLease } from '../utilities/deep-slice-lease.utility';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepWorkerFetchGate } from '../services/deep-worker-fetch-gate.service';
import { DeepWorkerHostGate } from '../services/deep-worker-host-gate.service';
import { hostKeyOf } from '../utilities/deep-job-host.utility';
import {
  committedMicroUsdOf,
  sliceLeaseUntil,
  slicePageRoom,
} from '../utilities/deep-job-limits.utility';
import { pageTurns, wavePageOutcomes } from '../utilities/deep-job-read-outcome.utility';
import { readCandidate } from '../utilities/deep-job-read-retry.utility';
import { selectPages, takeReplacement } from '../utilities/deep-job-selector.utility';
import { bandwidthPauseMs, headlessPageAllowance } from '../utilities/deep-worker-limits.utility';
import type { DeepLedgerJob } from '../types/deep-ledger.types';
import type { SpendScope, SpendTotals } from '../../governance/types/research-governance.types';
import type {
  BudgetShares,
  DeepJobCandidate,
  DeepJobPagesInput,
  DeepJobReadOutcome,
  PageTurns,
} from '../types/deep-discovery.types';
import type {
  DeepJobPhaseResult,
  DeepJobReadPage,
  DeepJobSliceContext,
} from '../types/deep-research.types';

/**
 * Reads this slice's share of pages through the ONE fetch path (`FetchService`: domain policy, robots.txt, SSRF
 * checks, size limits, the owner's allowance). The fair selector picks the pages plus a reserve; a page that fails
 * for good is replaced by the next reserve candidate of the same type, in waves, and each wave is written before
 * the next starts. A page is charged to the job before it is fetched; only an excerpt of its text is kept, and
 * only one wave of pages is in memory at a time. Links on a page are never followed. A source that is a post,
 * video or thread of a supported platform goes through `PlatformContentService` instead (free readers first; a paid
 * read only inside the job's money left); what those reads cost is booked once per wave into the job's own tally.
 * A page still waiting for its turn (behind this or another job's reads) when the phase ends is never counted as
 * failed: it goes back to the unread pages and gives its place in the page cap back. The same happens to every page
 * not started yet when the owner cancels or finishes the job: the job is asked again before each page.
 */
@Injectable()
export class DeepJobPagesManager {
  private readonly logger = new Logger(DeepJobPagesManager.name);

  constructor(
    private readonly fetch: FetchService,
    private readonly jobs: ResearchJobRepository,
    private readonly sources: ResearchJobSourceRepository,
    private readonly spend: ResearchSpendService,
    @Optional() private readonly gate: DeepWorkerFetchGate = new DeepWorkerFetchGate(),
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly sleep: (ms: number) => Promise<void> = sleepFor,
    @Optional() private readonly platformLinks?: PlatformContentService,
    @Optional() private readonly hosts: DeepWorkerHostGate = new DeepWorkerHostGate(),
    @Optional() private readonly ledger?: DeepJobLedgerService,
  ) {}

  async run(context: DeepJobSliceContext, input: DeepJobPagesInput): Promise<DeepJobPhaseResult> {
    const { tunables } = input;
    const room = Math.min(
      slicePageRoom(context.job, context.prices, input.bounds, input.draining, context.limits),
      tunables.readBatchSize,
    );
    const idle = { job: context.job, stop: null, rateLimited: false, idle: true };
    if (room <= 0) {
      return idle;
    }
    const [briefs, totals] = await Promise.all([
      this.sources.briefs(context.job.id, input.bounds.maxLinks),
      this.sources.readTotals(context.job.id),
    ]);
    const selection = selectPages(briefs, {
      wanted: room,
      extra: Math.ceil((room * tunables.extraCandidatePercent) / DEEP_PERCENT),
      maxPerSite: tunables.maxPagesPerSite,
      maxSourceTypeSharePercent: tunables.maxSourceTypeSharePercent,
      maxLanguageSharePercent: tunables.maxLanguageSharePercent,
      deepRankSharePercent: tunables.deepRankSharePercent,
      newSiteSharePercent: tunables.newSiteSharePercent,
      readHosts: totals.hosts,
      readTypes: totals.types,
      readLanguages: totals.languages,
    });
    return selection.primary.length === 0 ? idle : this.readInWaves(context, input, selection);
  }

  private async readInWaves(
    context: DeepJobSliceContext,
    input: DeepJobPagesInput,
    selection: { primary: DeepJobCandidate[]; reserve: Map<string, DeepJobCandidate[]> },
  ): Promise<DeepJobPhaseResult> {
    const { userId } = context.job;
    const scope: SpendScope = { userId, tally: [], closed: false };
    const startedAt = Date.now();
    let job: ResearchJob = context.job;
    let recorded: SpendTotals = totalsOf([], context.prices);
    let recordedAt = startedAt;
    let refused = false;
    let wave = selection.primary;
    let headlessLeft = headlessPageAllowance(wave.length, context.limits.headlessPageSharePercent);
    const headlessAllowed = (): boolean => {
      if (context.limits.headlessPageSharePercent >= DEEP_PERCENT) {
        return true;
      }
      headlessLeft -= 1;
      return headlessLeft >= 0;
    };
    const lost: DeepJobPhaseResult = { job: null, stop: null, rateLimited: false };
    let ended: DeepJobPhaseResult | null = null;
    await this.spend.runInScope(scope, async () => {
      while (wave.length > 0 && ended === null && !refused) {
        const charged = await this.jobs.checkpoint({
          jobId: job.id,
          leaseToken: context.leaseToken,
          leaseUntil: sliceLeaseUntil(context),
          add: { pagesUsed: wave.length, pagesAttempted: wave.length },
          triedSourceIds: wave.map((target) => target.id),
        });
        if (charged === null) {
          ended = lost;
          return;
        }
        job = charged;
        const waveStartedAt = Date.now();
        const { outcomes, linkCostMicroUsd, bytes } = await this.readWave(context, input, wave, {
          headlessAllowed,
          moneyLeft: () => this.moneyLeft(input, charged, scope, context),
        });
        // A congested or stopped phase is over for this slice: the pages left behind are read by a later one, if any.
        const congested = outcomes.some((outcome) => outcome.kind === 'DEFERRED');
        if (!congested) {
          await this.keepUnderBandwidth(context, bytes, Date.now() - waveStartedAt);
        }
        const totals = totalsOf(scope.tally, context.prices);
        const next = congested
          ? []
          : this.replacementsFor(wave, outcomes, selection.reserve, job, input, {
              spent: totals,
              pagePrice: context.prices.pageFetch + context.prices.pageExtract,
            });
        refused = outcomes.some(
          (outcome) =>
            outcome.kind === 'FAILED' && outcome.failure === DeepJobReadFailure.ALLOWANCE,
        );
        const now = Date.now();
        const written = await this.record(context, job, outcomes, next.length, {
          totals,
          recorded,
          elapsedMs: now - recordedAt,
          linkCostMicroUsd,
        });
        recordedAt = now;
        if (written === null) {
          ended = lost;
          return;
        }
        job = written;
        recorded = totals;
        wave = refused ? [] : next;
      }
    });
    // A fetch that outlives the phase lands on the owner's day row, not on the job.
    scope.closed = true;
    return (
      ended ?? { job, stop: refused ? DeepJobStopReason.ALLOWANCE_USED : null, rateLimited: false }
    );
  }

  /**
   * One wave of candidates, each read with its retries; the text is cut to an excerpt inside `readCandidate`. A page
   * is "started" once its fetch begins (or a platform read is asked); one that never started comes back DEFERRED.
   */
  private async readWave(
    context: DeepJobSliceContext,
    input: DeepJobPagesInput,
    wave: readonly DeepJobCandidate[],
    gates: { headlessAllowed: () => boolean; moneyLeft: () => number | null },
  ): Promise<{ outcomes: DeepJobReadOutcome[]; linkCostMicroUsd: number; bytes: number }> {
    const { headlessAllowed } = gates;
    let linkCostMicroUsd = 0;
    let bytes = 0;
    const { moneyLeft, takeFromCap } = capOfWave(gates.moneyLeft);
    const { perSiteConcurrency: concurrency, perSiteDelayMs: delayMs } = context.limits;
    const siteRule = { concurrency, delayMs };
    const budgets = shareOfBudget(
      wave.filter((target) => this.platformLinks?.supports(target.url) === true).length,
      moneyLeft,
    );
    // The cap is checked before every page, counting pages still in flight, so a wave stops at the cap
    // (ADR-311: a bought budget is a hard ceiling) instead of finishing all of its pages.
    const moneyAtStart = moneyLeft();
    const pagePrice = context.prices.pageFetch + context.prices.pageExtract;
    let inFlight = 0;
    let finished = 0;
    const turns = pageTurns(context.limits.pagesPhaseMs);
    const capReached = (): boolean => {
      const left = moneyLeft();
      if (left === null || moneyAtStart === null) {
        return false;
      }
      const measured = finished > 0 ? (moneyAtStart - left) / finished : 0;
      return left - inFlight * Math.max(pagePrice, measured) <= 0;
    };
    const batch = await runFetchBatch(wave, {
      urlOf: (target) => target.url,
      worker: async (target): Promise<DeepJobReadOutcome> => {
        const isPlatformLink = this.platformLinks?.supports(target.url) === true;
        // Any other page is asked for once it has its turn, right before its fetch.
        if (turns.over() || (isPlatformLink && !(await this.mayStart(context, turns)))) {
          return { kind: 'DEFERRED', id: target.id };
        }
        if (isPlatformLink) {
          turns.started.add(target.id);
        }
        const link = await this.readAsPlatformLink(context, target, budgets, takeFromCap);
        linkCostMicroUsd += link.costMicroUsd;
        if (link.outcome === null && capReached()) {
          return { kind: 'BLOCKED', id: target.id, failure: DeepJobReadFailure.MONEY_CAP };
        }
        inFlight += link.outcome === null ? 1 : 0;
        return (
          link.outcome ??
          readCandidate(target.id, {
            fetch: () => {
              const excludeKinds = headlessAllowed() ? [] : [FetchStrategyKind.HEADLESS_BROWSER];
              // One website is read gently (pages at once, time between starts), then the worker-wide gate holds the
              // pages of every job this container runs under one total.
              return this.hosts.run(hostKeyOf(target.url), siteRule, () =>
                this.gate.run(context.limits.fetchesTotal, async () => {
                  await this.mayStart(context, turns);
                  turns.begin(target.id);
                  const page = await this.fetch.fetchPage(
                    context.job.userId,
                    { url: target.url },
                    FetchPurpose.PAGE,
                    { excludeKinds },
                  );
                  bytes += page.cacheHit ? 0 : page.byteSize;
                  return page;
                }),
              );
            },
            retries: input.tunables.readRetries,
            backoffMs: input.tunables.readRetryBackoffMs,
            sleep: this.sleep,
          }).finally(() => {
            inFlight -= 1;
            finished += 1;
          })
        );
      },
      concurrency: context.limits.fetchesPerJob,
      deadlineMs: context.limits.pagesPhaseMs * DEEP_PAGES_FINISH_FACTOR,
    });
    const outcomes = wavePageOutcomes(wave, batch, turns.started);
    return { outcomes, linkCostMicroUsd, bytes };
  }

  /** Asked right before a page is read: whether this worker still holds the job and its owner still wants more pages. */
  private async mayStart(context: DeepJobSliceContext, turns: PageTurns): Promise<boolean> {
    if (!turns.over() && !(await renewSliceLease(this.jobs, context))) {
      turns.stop();
    }
    return !turns.over();
  }

  /**
   * A job downloads at most its bandwidth setting on average: after a wave that came in faster, it waits the
   * difference (never longer than a quarter of the lease, so the job keeps its lease). It slows down, never fails.
   */
  private async keepUnderBandwidth(
    context: DeepJobSliceContext,
    bytes: number,
    elapsedMs: number,
  ): Promise<void> {
    const pause = bandwidthPauseMs(bytes, elapsedMs, context.limits.bandwidthKbPerSecPerJob);
    if (pause > 0) {
      await this.sleep(Math.min(pause, Math.floor(context.limits.leaseMs / 4)));
    }
  }

  private async readAsPlatformLink(
    context: DeepJobSliceContext,
    target: DeepJobCandidate,
    budgets: BudgetShares,
    takeFromCap: (microUsd: number) => void,
  ): Promise<{ outcome: DeepJobReadOutcome | null; costMicroUsd: number }> {
    if (this.platformLinks?.supports(target.url) !== true) {
      return { outcome: null, costMicroUsd: 0 };
    }
    const budgetMicroUsd = budgets.take();
    const job: DeepLedgerJob = { ...context.job, leaseToken: context.leaseToken };
    const ledger = this.ledger?.appliesTo(job) === true ? this.ledger : undefined;
    const operationId = `link:${target.id}`;
    // The share is the most the read may pay. Refused: no vendor is asked, the link is read as a plain page.
    if (
      ledger !== undefined &&
      (await ledger.open(job, operationId, budgetMicroUsd ?? 0)) !== DeepJobHoldResult.HELD
    ) {
      budgets.giveBack(budgetMicroUsd);
      return { outcome: null, costMicroUsd: 0 };
    }
    const ask = { userId: context.job.userId, jobId: context.job.id, budgetMicroUsd };
    const read = await readPlatformLink(this.platformLinks, target, ask, (line) =>
      this.logger.warn(line),
    );
    // Booked before the share goes back, so the next read of this wave sees the money as spent, never as free.
    const record = (): void => {
      if (read.costMicroUsd > 0) {
        this.spend.recordCost(ask.userId, ResearchSpendKind.PLATFORM, read.costMicroUsd, 'VENDOR');
      }
    };
    if (ledger === undefined) {
      record();
      budgets.giveBack(budgetMicroUsd);
      return read;
    }
    this.spend.runOnLedger(record);
    const unpaid = isUnpaidLinkRead(read);
    takeFromCap(unpaid ? (budgetMicroUsd ?? 0) : read.costMicroUsd);
    budgets.giveBack(budgetMicroUsd);
    return this.endLinkCharge(ledger, job, operationId, read, unpaid);
  }

  private async endLinkCharge(
    ledger: DeepJobLedgerService,
    job: DeepLedgerJob,
    operationId: string,
    read: PlatformLinkRead,
    unpaid: boolean,
  ): Promise<{ outcome: DeepJobReadOutcome | null; costMicroUsd: number }> {
    if (unpaid) {
      await ledger.unknown(job, operationId, read.unanswered === true ? null : read.costMicroUsd);
      return { outcome: read.outcome, costMicroUsd: 0 };
    }
    await ledger.settle(job, operationId, read.costMicroUsd);
    return read;
  }

  /** Money still free under the job's cap, counting this slice's spend so far; null when the job has no cap. */
  private moneyLeft(
    input: DeepJobPagesInput,
    job: ResearchJob,
    scope: SpendScope,
    context: DeepJobSliceContext,
  ): number | null {
    return input.bounds.maxCostMicroUsd === null
      ? null
      : input.bounds.maxCostMicroUsd -
          committedMicroUsdOf(job) -
          totalsOf(scope.tally, context.prices).costMicroUsd;
  }

  /** The next wave: one reserve candidate per page that was not read, while the page cap and the money allow. */
  private replacementsFor(
    wave: readonly DeepJobCandidate[],
    outcomes: readonly DeepJobReadOutcome[],
    reserve: Map<string, DeepJobCandidate[]>,
    job: ResearchJob,
    input: DeepJobPagesInput,
    money: { spent: SpendTotals; pagePrice: number },
  ): DeepJobCandidate[] {
    const byId = new Map(wave.map((target) => [target.id, target]));
    let pagesLeft = input.bounds.maxPages - job.pagesUsed;
    let moneyLeft =
      input.bounds.maxCostMicroUsd === null
        ? null
        : input.bounds.maxCostMicroUsd - committedMicroUsdOf(job) - money.spent.costMicroUsd;
    const next: DeepJobCandidate[] = [];
    for (const outcome of outcomes) {
      const failed = byId.get(outcome.id);
      if (
        outcome.kind === 'READ' ||
        outcome.kind === 'DEFERRED' ||
        failed === undefined ||
        pagesLeft <= 0
      ) {
        continue;
      }
      if (moneyLeft !== null && (moneyLeft <= 0 || moneyLeft < money.pagePrice)) {
        break;
      }
      const replacement = takeReplacement(reserve, failed);
      if (replacement === null) {
        break;
      }
      next.push(replacement);
      pagesLeft -= 1;
      moneyLeft = moneyLeft === null ? null : moneyLeft - money.pagePrice;
    }
    return next;
  }

  /** One wave's results and counters in one fenced write; `recorded` is what earlier waves already wrote. */
  private async record(
    context: DeepJobSliceContext,
    job: ResearchJob,
    outcomes: readonly DeepJobReadOutcome[],
    replaced: number,
    spend: {
      totals: SpendTotals;
      recorded: SpendTotals;
      elapsedMs: number;
      linkCostMicroUsd: number;
    },
  ): Promise<ResearchJob | null> {
    const { totals, recorded } = spend;
    const readPages: DeepJobReadPage[] = [];
    const failedPages: Array<{ id: string; failureCode: string }> = [];
    const deferred: string[] = [];
    let blocked = 0;
    for (const outcome of outcomes) {
      if (outcome.kind === 'DEFERRED') {
        deferred.push(outcome.id);
      } else if (outcome.kind === 'READ') {
        readPages.push({
          id: outcome.id,
          title: outcome.page.title,
          snippet: outcome.page.excerpt,
          contentHash: outcome.page.contentHash,
          readRoute: outcome.page.route,
        });
      } else {
        failedPages.push({ id: outcome.id, failureCode: outcome.failure });
        blocked += outcome.kind === 'BLOCKED' ? 1 : 0;
      }
    }
    const written = await this.jobs.checkpoint({
      jobId: job.id,
      leaseToken: context.leaseToken,
      leaseUntil: sliceLeaseUntil(context),
      add: {
        pagesRead: readPages.length,
        // A robots or policy refusal was never attempted: it is counted as blocked, not as an attempt.
        pagesAttempted: -blocked - deferred.length,
        // A page never started gives its place in the page cap back.
        pagesUsed: -deferred.length,
        pagesBlocked: blocked,
        pagesReplaced: replaced,
        pageFetches: totals.pageFetches - recorded.pageFetches,
        costMicroUsd: totals.costMicroUsd - recorded.costMicroUsd,
        // Already inside costMicroUsd; kept apart so the owner's report can show what vendors charged.
        vendorCostMicroUsd: spend.linkCostMicroUsd,
        activeMs: spend.elapsedMs,
      },
      readPages,
      failedPages,
      untriedSourceIds: deferred,
      // A wave that started nothing is no progress: it must not reset the restart counter.
      progressed: deferred.length < outcomes.length,
    });
    this.metrics?.recordDeepPages(readPages.length, failedPages.length - blocked);
    this.logger.log(
      `research.deep pages job=${job.id} asked=${String(outcomes.length)} read=${String(readPages.length)} blocked=${String(blocked)} deferred=${String(deferred.length)}`,
    );
    return written;
  }
}
