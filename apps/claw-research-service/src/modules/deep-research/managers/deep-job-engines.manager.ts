import { Injectable, Logger, Optional } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { SearchProviderRepository } from '../../search/repositories/search-provider.repository';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { sha256Hex } from '../../../common/utilities/hash.utility';
import { runWithPaidRequestGate } from '../../../common/utilities/paid-request-scope.utility';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import type { DeepJobRequestCharges } from '../types/deep-ledger.types';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import { DEEP_JOB_LABEL_MAX_CHARS } from '../constants/deep-discovery.constants';
import { enginesOf, unbookedCostOf } from '../utilities/deep-job-engines.utility';
import { engineFiltersOf } from '../utilities/deep-job-query-spec.utility';
import {
  isRateLimitedFailure,
  moneyRefusalReasonOf,
  requestsSentOf,
} from '../utilities/deep-job-search-phase.utility';
import { originEngineOf } from '../utilities/deep-job-origin.utility';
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
    @Optional() private readonly ledger?: DeepJobLedgerService,
  ) {}

  /** The rows fit for this job, with call prices; empty when none is enabled, keyed or out of credit. */
  async enginesFor(prices: UnitCosts): Promise<DeepJobEngine[]> {
    return enginesOf((await this.providers?.findForDeepResearch()) ?? [], prices);
  }

  async ask(request: DeepJobQueryRequest): Promise<DeepJobQueryAnswer> {
    // A job that holds money first never asks a row whose price nobody set.
    const engines = request.engines.filter(
      (engine) => request.ledger === undefined || engine.priced,
    );
    if (engines.length < request.engines.length) {
      this.logger.warn('research.deep engines without a price are not asked');
    }
    const answers = await this.askRows(request, engines);
    const answer: DeepJobQueryAnswer = {
      hits: [],
      sent: 0,
      answered: 0,
      cached: 0,
      engines: [],
      rateLimited: false,
      allowanceRefused: false,
      moneyRefused: false,
    };
    for (const part of answers) {
      answer.hits.push(...part.hits);
      answer.sent += part.sent;
      answer.answered += part.answered;
      answer.cached += part.cached;
      answer.engines.push(...part.engines);
      answer.rateLimited = answer.rateLimited || part.rateLimited;
      answer.allowanceRefused = answer.allowanceRefused || part.allowanceRefused;
      answer.moneyRefused = answer.moneyRefused || part.moneyRefused;
    }
    answer.engines = [...new Set(answer.engines)];
    answer.byEngine = answers.flatMap((part) => part.byEngine ?? []);
    return answer;
  }

  /**
   * Every row at once. A row that breaks outside its own search (its breaker state or its charge cannot be read or
   * written) is left out and the others' results are kept; only when every row breaks does the query fail.
   */
  private async askRows(
    request: DeepJobQueryRequest,
    engines: readonly DeepJobEngine[],
  ): Promise<DeepJobQueryAnswer[]> {
    const settled = await Promise.allSettled(
      engines.map(async (engine) => {
        const startedAt = request.now();
        const answer = await this.askRow(request, engine);
        answer.byEngine = [
          {
            rowId: engine.row.id,
            sent: answer.sent,
            answered: answer.answered,
            keys: answer.hits.map((hit) => hit.canonicalKey),
            ms: Math.max(0, request.now() - startedAt),
          },
        ];
        return answer;
      }),
    );
    const answers: DeepJobQueryAnswer[] = [];
    const broken: unknown[] = [];
    for (const [index, result] of settled.entries()) {
      if (result.status === 'fulfilled') {
        answers.push(result.value);
      } else {
        broken.push(result.reason);
        const name = engines.at(index)?.row.name ?? '';
        this.logger.warn(
          `research.deep engine broke row=${name}: ${describeErrorForLog(result.reason)}`,
        );
      }
    }
    if (answers.length === 0 && broken.length > 0) {
      throw broken.at(0);
    }
    return answers;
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
      moneyRefused: false,
    };
    const seen = new Set<string>();
    const { tunables } = request;
    const pages = Math.min(tunables.pagesPerQuery, engine.maxPages ?? tunables.pagesPerQuery);
    for (let page = 1; page <= pages; page += 1) {
      if (await this.isSetAside(request, row.id)) {
        break;
      }
      answer.sent += 1;
      const charges = this.chargesFor(request, engine, page);
      try {
        const result = await this.charged(charges, () =>
          this.search.executeEnginePage(
            request.userId,
            {
              query: request.query,
              maxResults: tunables.resultsPerPage,
              filters: engineFiltersOf(request.meta, request.window),
              start: (page - 1) * tunables.resultsPerPage,
            },
            row,
            true,
          ),
        );
        // An answer with no provider outcome gave up after sending: nobody knows what will be billed.
        await (result.providers.length === 0 ? charges?.failed(false) : charges?.answered());
        answer.answered += 1;
        if (charges === undefined) {
          this.bookCost(request.userId, engine, unbookedCostOf(engine, result));
        }
        answer.cached += result.cached === true ? 1 : 0;
        const hits = hitsOfPage({
          query: request.query,
          results: result.results,
          weight: request.weight,
          engine: row.name.slice(0, DEEP_JOB_LABEL_MAX_CHARS),
          origin: originEngineOf(row),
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
        await charges?.failed(isRateLimitedFailure(error));
        if (charges === undefined) {
          this.bookFailedCall(request.userId, engine, error);
        }
        break;
      }
    }
    return answer;
  }

  /**
   * A call that failed is booked at the full estimate for every request that left the service: the vendor may still
   * bill it, and a cost never booked is a cost nobody sees. A call refused for the allowance is not. When the vendor
   * said "too many requests", the request it turned away is not billed; the ones sent before it are.
   */
  private bookFailedCall(userId: string, engine: DeepJobEngine, error: unknown): void {
    if (isAllowanceRefusal(error)) {
      return;
    }
    const sent = requestsSentOf(error);
    const billable = isRateLimitedFailure(error) ? Math.max(0, sent - 1) : sent;
    this.bookCost(userId, engine, engine.callPriceMicroUsd * billable);
  }

  /** One hold per request of this row's page; none for a job without a ledger or a row that costs nothing. */
  private chargesFor(
    request: DeepJobQueryRequest,
    engine: DeepJobEngine,
    page: number,
  ): DeepJobRequestCharges | undefined {
    if (request.ledger === undefined || engine.callPriceMicroUsd <= 0) {
      return undefined;
    }
    // The same job, row, query and page give the same id, so a restarted worker never pays twice.
    const prefix = `s:${engine.row.id}:${sha256Hex(request.query).slice(0, 32)}:${String(page)}`;
    return this.ledger?.requests(request.ledger, prefix, engine.callPriceMicroUsd, request.lineKey);
  }

  private charged<T>(
    charges: DeepJobRequestCharges | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    if (charges === undefined) {
      return work();
    }
    const gated = (): Promise<T> => runWithPaidRequestGate(charges.gate, work);
    return this.spend === undefined ? gated() : this.spend.runOnLedger(gated);
  }

  private bookCost(userId: string, engine: DeepJobEngine, costMicroUsd: number): void {
    if (costMicroUsd > 0) {
      this.spend?.recordCost(userId, ResearchSpendKind.SEARCH, costMicroUsd, engine.row.kind);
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
    if (isAllowanceRefusal(error) && error.code === ResearchErrorCode.JOB_MONEY_REFUSED) {
      // A call that already ran is only skipped; a full cap ends the searching.
      answer.moneyRefused = moneyRefusalReasonOf(error) === DeepJobHoldResult.NO_ROOM;
      return;
    }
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
