import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { SearchProviderRepository } from '../../search/repositories/search-provider.repository';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import { DEEP_JOB_LABEL_MAX_CHARS } from '../constants/deep-discovery.constants';
import { enginesOf } from '../utilities/deep-job-engines.utility';
import { engineFiltersOf } from '../utilities/deep-job-query-spec.utility';
import { isRateLimitedFailure } from '../utilities/deep-job-search-phase.utility';
import { hitsOfPage } from '../utilities/deep-job-sources.utility';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type {
  DeepJobEngine,
  DeepJobQueryAnswer,
  DeepJobQueryRequest,
} from '../types/deep-discovery.types';

/**
 * Sends one query to every engine row a Deep research job may ask, in parallel, one to three result pages each
 * (plan 6.3 P2). One row failing, running out of credit or being rate limited never stops the others: that row alone
 * is set aside. Depth comes from many queries; a page that brings nothing new ends that row's paging for the query.
 */
@Injectable()
export class DeepJobEnginesManager {
  private readonly logger = new Logger(DeepJobEnginesManager.name);

  constructor(
    private readonly search: SearchExecutionService,
    @Optional() private readonly providers?: SearchProviderRepository,
    @Optional() private readonly spend?: ResearchSpendService,
  ) {}

  /** The rows fit for this job, with call prices; empty when none is enabled, keyed or out of credit. */
  async enginesFor(prices: UnitCosts): Promise<DeepJobEngine[]> {
    return enginesOf((await this.providers?.findForDeepResearch()) ?? [], prices);
  }

  async ask(request: DeepJobQueryRequest): Promise<DeepJobQueryAnswer> {
    const answers = await Promise.all(
      request.engines.map((engine) => this.askRow(request, engine)),
    );
    const answer: DeepJobQueryAnswer = {
      hits: [],
      sent: 0,
      answered: 0,
      cached: 0,
      engines: [],
      rateLimited: false,
      allowanceRefused: false,
    };
    for (const part of answers) {
      answer.hits.push(...part.hits);
      answer.sent += part.sent;
      answer.answered += part.answered;
      answer.cached += part.cached;
      answer.engines.push(...part.engines);
      answer.rateLimited = answer.rateLimited || part.rateLimited;
      answer.allowanceRefused = answer.allowanceRefused || part.allowanceRefused;
    }
    answer.engines = [...new Set(answer.engines)];
    return answer;
  }

  /** One row: its pages in order, stopping at the first failure, an empty page or a page with nothing new. */
  private async askRow(
    request: DeepJobQueryRequest,
    engine: DeepJobEngine,
  ): Promise<DeepJobQueryAnswer> {
    const { row } = engine;
    const answer: DeepJobQueryAnswer = {
      hits: [],
      sent: 0,
      answered: 0,
      cached: 0,
      engines: [],
      rateLimited: false,
      allowanceRefused: false,
    };
    const seen = new Set<string>();
    const { tunables } = request;
    const pages = Math.min(tunables.pagesPerQuery, engine.maxPages ?? tunables.pagesPerQuery);
    for (let page = 1; page <= pages; page += 1) {
      if (await this.isSetAside(request, row.id)) {
        break;
      }
      answer.sent += 1;
      try {
        const result = await this.search.executeEnginePage(
          request.userId,
          {
            query: request.query,
            maxResults: tunables.resultsPerPage,
            filters: engineFiltersOf(request.meta),
            start: (page - 1) * tunables.resultsPerPage,
          },
          row,
          true,
        );
        answer.answered += 1;
        this.bookRowPrice(request.userId, engine, false);
        answer.cached += result.cached === true ? 1 : 0;
        const hits = hitsOfPage({
          query: request.query,
          results: result.results,
          weight: request.weight,
          engine: row.name.slice(0, DEEP_JOB_LABEL_MAX_CHARS),
          page,
          perPage: tunables.resultsPerPage,
          meta: request.meta,
        });
        const fresh = hits.filter((hit) => !seen.has(hit.canonicalKey));
        for (const hit of hits) {
          seen.add(hit.canonicalKey);
        }
        answer.hits.push(...hits);
        if (hits.length > 0) {
          answer.engines.push(row.name);
        }
        // An engine that ignores paging answers page 2 with page 1 again: nothing new ends its paging.
        if (fresh.length === 0) {
          break;
        }
      } catch (error) {
        this.noteFailure(request, row.id, row.name, error, answer);
        this.bookRowPrice(request.userId, engine, true, error);
        break;
      }
    }
    return answer;
  }

  /**
   * The search service already books an answered call at the row's own price, else the admin's price of its kind.
   * Only what the dearer of the two adds to that is booked on top (nothing when the row price is the dearer). A call that failed (but was not refused for a rate limit or the allowance) is booked at the full
   * estimate: the vendor may still bill it, and a cost never booked is a cost nobody sees.
   */
  private bookRowPrice(
    userId: string,
    engine: DeepJobEngine,
    failed: boolean,
    error?: unknown,
  ): void {
    if (failed && (isAllowanceRefusal(error) || isRateLimitedFailure(error))) {
      return;
    }
    const extra = failed
      ? engine.callPriceMicroUsd
      : engine.callPriceMicroUsd - engine.bookedPriceMicroUsd;
    if (extra > 0) {
      this.spend?.recordCost(userId, ResearchSpendKind.SEARCH, extra, engine.row.kind);
    }
  }

  private async isSetAside(request: DeepJobQueryRequest, rowId: string): Promise<boolean> {
    const until = request.pausedUntil.get(rowId);
    return until !== undefined && until > request.now() ? true : this.search.engineIsOpen(rowId);
  }

  /** A rate limit backs that row off for a while; any other failure leaves it to its breaker. */
  private noteFailure(
    request: DeepJobQueryRequest,
    rowId: string,
    rowName: string,
    error: unknown,
    answer: DeepJobQueryAnswer,
  ): void {
    if (isAllowanceRefusal(error)) {
      answer.allowanceRefused = true;
      return;
    }
    if (isRateLimitedFailure(error)) {
      answer.rateLimited = true;
      request.pausedUntil.set(rowId, request.now() + request.tunables.rateLimitBackoffMs);
    }
    this.logger.warn(`research.deep engine failed row=${rowName}: ${describeErrorForLog(error)}`);
  }
}
