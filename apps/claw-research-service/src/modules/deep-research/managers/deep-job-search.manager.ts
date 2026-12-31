import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { FetchService } from '../../fetch/services/fetch.service';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { DEEP_JOB_PRIMARY_WEIGHT } from '../constants/deep-research.constants';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepResearchPacerService } from '../services/deep-research-pacer.service';
import { queryCostOf } from '../utilities/deep-job-engines.utility';
import { sliceLeaseUntil, sliceTimeIsUp } from '../utilities/deep-job-limits.utility';
import {
  embeddedArticleUrl,
  isRedirectLink,
  resolvedArticleUrl,
} from '../utilities/deep-job-news-link.utility';
import { markProviderReads } from '../utilities/deep-job-provider-read.utility';
import { sourceTypeOf } from '../utilities/deep-job-sources.utility';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import {
  emptySearchPhase,
  mergedAnswers,
  noteQuery,
} from '../utilities/deep-job-search-phase.utility';
import { planDocumentOf } from '../utilities/deep-plan-document.utility';
import { dateWindowOf, isOutsideWindow } from '../utilities/deep-research-scope.utility';
import { addedEngineStats, routeEngines } from '../utilities/deep-routing.utility';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { DeepJobEnginesManager } from './deep-job-engines.manager';
import type {
  DeepDiscoveryTunables,
  DeepJobEngine,
  DeepJobQueryAnswer,
  DeepJobSearchInput,
} from '../types/deep-discovery.types';
import type { DeepDateWindow } from '../types/deep-research-scope.types';
import type {
  DeepJobHit,
  DeepJobSearchPhase,
  DeepJobSliceContext,
} from '../types/deep-research.types';

/**
 * The searches of one slice, one query at a time and paced; each query goes to every engine row fit for a Deep
 * research job (`DeepJobEnginesManager`). Each call holds the owner's `WEB_SEARCH` unit like any research search.
 * News redirect links are turned into the article address before anything is ranked or read.
 */
@Injectable()
export class DeepJobSearchManager {
  private readonly logger = new Logger(DeepJobSearchManager.name);

  constructor(
    private readonly engines: DeepJobEnginesManager,
    private readonly fetch: FetchService,
    private readonly jobs: ResearchJobRepository,
    private readonly pacer: DeepResearchPacerService,
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly ledger?: DeepJobLedgerService,
  ) {}

  async run(context: DeepJobSliceContext, input: DeepJobSearchInput): Promise<DeepJobSearchPhase> {
    const state = planStateOf(context.job.planState);
    const phase = emptySearchPhase(context.job.consecutiveFailures, state);
    if (input.engines.length === 0) {
      phase.untried = [...input.queries];
      phase.stop = DeepJobStopReason.NO_SEARCH_PROVIDER;
      return phase;
    }
    const pausedUntil = new Map<string, number>();
    const window = dateWindowOf(
      state.scope,
      planDocumentOf(context.job.researchPlan)?.dateHint,
      context.job.createdAt,
    );
    for (const [index, query] of input.queries.entries()) {
      if (!(await this.mayContinue(context, phase, input))) {
        phase.untried = input.queries.slice(index);
        break;
      }
      await this.searchOne(context, query, input, phase, { pausedUntil, window });
    }
    const dated = phase.hits.filter((hit) => !isOutsideWindow(hit.publishedAt, window));
    const addressed = await this.withArticleAddresses(context, input.tunables, dated);
    phase.hits = await this.withProviderReads(context, addressed);
    return phase;
  }

  /** Marks the pages a search provider already returned the text of (`research.useProviderContent`). */
  private async withProviderReads(
    context: DeepJobSliceContext,
    hits: DeepJobHit[],
  ): Promise<DeepJobHit[]> {
    const { useProviderContent, providerContentMinChars } = researchSettingsRegistry.settings;
    if (!readResearchSetting(this.settings, useProviderContent)) {
      return hits;
    }
    return markProviderReads(hits, {
      minChars: readResearchSetting(this.settings, providerContentMinChars),
      concurrency: context.limits.fetchesPerJob,
      deadlineMs: context.limits.pagesPhaseMs,
      mayUse: (url) => this.fetch.mayUseProviderText(url),
    });
  }

  /** Stops on a spent bound, a failing engine set, the money cap, the job's own clock, a lost lease or a cancel. */
  private async mayContinue(
    context: DeepJobSliceContext,
    phase: DeepJobSearchPhase,
    input: DeepJobSearchInput,
  ): Promise<boolean> {
    const failing =
      phase.rateLimited || phase.consecutiveFailures >= context.limits.failuresBeforeBackoff;
    const retrying = failing && phase.attempted.length > 0;
    if (phase.stop !== null || retrying || phase.moneyCapped) {
      return false;
    }
    const left = input.moneyLeft();
    if (left !== null && left < queryCostOf(input.engines, input.tunables.pagesPerQuery)) {
      phase.moneyCapped = true;
      return false;
    }
    const timeBound = input.maxMinutes === undefined ? undefined : { maxMinutes: input.maxMinutes };
    if (sliceTimeIsUp(context.job, context.startedAt + phase.queuedMs, Date.now(), timeBound)) {
      return false;
    }
    phase.queuedMs += await this.pacer.wait(context.settings.searchIntervalMs);
    const held = await this.jobs.heartbeat(
      context.job.id,
      context.leaseToken,
      sliceLeaseUntil(context),
    );
    phase.lost = held === null;
    return held !== null && !held.cancelRequested && !held.finishing;
  }

  private async searchOne(
    context: DeepJobSliceContext,
    query: string,
    input: DeepJobSearchInput,
    phase: DeepJobSearchPhase,
    shared: { pausedUntil: Map<string, number>; window: DeepDateWindow | null },
  ): Promise<void> {
    phase.attempted.push(query);
    const state = planStateOf(context.job.planState);
    // An option's searches are bought to be wide: they are never routed away from a row.
    const route =
      input.tunables.adaptiveRoutingEnabled && input.lineKey === undefined
        ? routeEngines({
            engines: input.engines,
            stats: addedEngineStats(state.engines ?? {}, phase.engines),
            sent: context.job.queriesUsed - input.queries.length + phase.attempted.length - 1,
            sampleQueries: input.tunables.routingSampleQueries,
            perQuery: input.tunables.routingEnginesPerQuery,
          })
        : { asked: [...input.engines], rest: [] };
    const ask = (engines: readonly DeepJobEngine[]): Promise<DeepJobQueryAnswer> =>
      this.engines.ask({
        userId: context.job.userId,
        query,
        meta: input.meta[queryKeyOf(query)],
        weight: query === context.job.topic ? DEEP_JOB_PRIMARY_WEIGHT : 1,
        engines,
        tunables: input.tunables,
        pausedUntil: shared.pausedUntil,
        window: shared.window,
        now: Date.now,
        ...(this.ledger?.appliesTo(context.job) === true
          ? { ledger: { ...context.job, leaseToken: context.leaseToken } }
          : {}),
        ...(input.lineKey === undefined ? {} : { lineKey: input.lineKey }),
      });
    const first = await ask(route.asked);
    const answer =
      first.answered > 0 || first.moneyRefused || first.allowanceRefused || route.rest.length === 0
        ? first
        : mergedAnswers(first, await ask(route.rest));
    // The cap is full: the query counts as sent and the slice stops asking.
    phase.moneyCapped = phase.moneyCapped || answer.moneyRefused;
    if (answer.allowanceRefused && answer.answered === 0) {
      phase.stop = DeepJobStopReason.ALLOWANCE_USED;
      phase.requestsSent += answer.sent;
      return;
    }
    noteQuery(
      phase,
      answer,
      input.knownKeys,
      input.meta[queryKeyOf(query)]?.language,
      input.knownHosts,
    );
    if (phase.rateLimited) {
      this.pacer.penalize(input.tunables.rateLimitBackoffMs);
    }
  }

  /**
   * Turns news redirect links into the article address, through the same safe fetch path every read uses (SSRF,
   * robots, size limits); an older link is decoded without any request. A link that cannot be resolved is dropped:
   * its wrapper page is not the article. At most `newsResolvePerSlice` are resolved per slice; the rest are dropped.
   */
  private async withArticleAddresses(
    context: DeepJobSliceContext,
    tunables: DeepDiscoveryTunables,
    hits: readonly DeepJobHit[],
  ): Promise<DeepJobHit[]> {
    let budget = tunables.newsResolvePerSlice;
    const resolved: DeepJobHit[] = [];
    for (const hit of hits) {
      if (!isRedirectLink(hit.url)) {
        resolved.push(hit);
        continue;
      }
      const decoded = embeddedArticleUrl(hit.url);
      const article = decoded ?? (budget > 0 ? await this.resolveByFetch(context, hit.url) : null);
      budget -= decoded === null ? 1 : 0;
      if (article !== null) {
        resolved.push({
          ...hit,
          url: article,
          canonicalKey: canonicalUrlKey(article),
          host: hostLaneKey(article),
          sourceType: sourceTypeOf(hostLaneKey(article), hit.sourceType),
        });
      }
    }
    return resolved;
  }

  private async resolveByFetch(context: DeepJobSliceContext, url: string): Promise<string | null> {
    try {
      const page = await this.fetch.fetchPage(context.job.userId, { url });
      return resolvedArticleUrl(page.finalUrl);
    } catch (error) {
      this.logger.warn(`research.deep news link not resolved: ${describeErrorForLog(error)}`);
      return null;
    }
  }
}
