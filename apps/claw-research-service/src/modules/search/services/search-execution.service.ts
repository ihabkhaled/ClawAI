import { mergeProviderResults } from '../utilities/merge-provider-results.utility';
import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';

import {
  PROVIDER_RESULTS_CEILING,
  SEARCH_DEFAULT_MAX_RESULTS,
  SEARCH_DEFAULT_TIMEOUT_MS,
  SERPAPI_RESULTS_PER_PAGE,
} from '../../../common/constants/search.constants';
import { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { SearchExecutionMode } from '../../../common/enums/search-execution-mode.enum';
import { SearchProviderRunStatus } from '../../../common/enums/search-provider-run-status.enum';
import { SearchRunStatus } from '../../../common/enums/search-run-status.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { DomainPolicyOutcome } from '../../fetch/enums/domain-policy-outcome.enum';
import { evaluateDomainPolicy } from '../../fetch/utilities/domain-policy.utility';
import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { ResearchUsageService } from '../../../common/services/research-usage.service';
import {
  describeFetchFailure,
  describeSecretBearingFailureForLog,
} from '../../../common/utilities/describe-fetch-failure.utility';
import { isAllowanceRefusal } from '../../../common/utilities/research-allowance.utility';
import { paidRequestGate } from '../../../common/utilities/paid-request-scope.utility';
import { ResearchUsageLease } from '../../../common/utilities/research-usage-lease.utility';
import { withSafeErrorMessage } from '../../../common/utilities/stored-failure-text.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import type { PaidExpansionBudget } from '../utilities/paid-expansion-budget.utility';
import { SearchAdapterFactory } from '../adapters/search-adapter.factory';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { providerScore } from '../utilities/provider-kind-catalogue.utility';
import { SearchRunRepository } from '../repositories/search-run.repository';
import { SearchProviderCreditService } from './search-provider-credit.service';
import { SearchProviderHealthService } from './search-provider-health.service';
import { SearchProviderService } from './search-provider.service';
import { SearchResultCacheService } from './search-result-cache.service';
import { SearchDailyBudgetService } from './search-daily-budget.service';
import { isPaidSearchProvider } from '../utilities/paid-search-provider.utility';
import { isJobOnlyProvider } from '../utilities/job-only-provider.utility';
import { classifySearchError, httpStatusOf } from '../utilities/classify-search-error.utility';
import {
  isGoogleProvider,
  narrowToExpansionProviders,
  withoutGoogleProviders,
} from '../utilities/expansion-provider.utility';
import { firstCallBilledPages } from '../utilities/generic-http-request.utility';
import { isAskableProvider } from '../utilities/provider-askable.utility';
import { publishedRangeOf } from '../utilities/search-date-filter.utility';
import { languageFilterOf, searchCacheKey } from '../utilities/search-cache-key.utility';
import type { ExecuteSearchDto } from '../dto/execute-search.dto';
import type { Prisma, SearchProvider, SearchRun } from '../../../generated/prisma';
import type {
  GoogleRoute,
  ProviderCallEntry,
  ProviderSelection,
} from '../types/search-provider-selection.types';
import type {
  SearchExecutionResult,
  SearchProviderOutcome,
} from '../types/search-execution-result.types';
import type {
  PagedSearchDto,
  SearchAdapterContext,
  SearchRequest,
  SearchResult,
} from '../types/search.types';
import type { PaidRequestTicket } from '../../../common/types/paid-request.types';

/** Raised when a provider outlives its bound; classified as TIMEOUT. */
class SearchProviderTimeoutError extends Error {
  constructor(boundMs: number) {
    super(`Search provider timed out after ${String(boundMs)}ms`);
    this.name = 'TimeoutError';
  }
}

@Injectable()
export class SearchExecutionService {
  private readonly logger = new Logger(SearchExecutionService.name);

  constructor(
    private readonly providerRepository: SearchProviderRepository,
    private readonly runRepository: SearchRunRepository,
    private readonly providerService: SearchProviderService,
    private readonly adapterFactory: SearchAdapterFactory,
    private readonly researchUsage: ResearchUsageService,
    private readonly health: SearchProviderHealthService,
    private readonly cache: SearchResultCacheService,
    @Optional() private readonly spend?: ResearchSpendService,
    @Optional() private readonly metrics?: ResearchMetricsService,
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly credit?: SearchProviderCreditService,
    @Optional() private readonly dailyBudget?: SearchDailyBudgetService,
  ) {}

  async execute(userId: string, dto: ExecuteSearchDto): Promise<SearchExecutionResult> {
    const maxResults = dto.maxResults ?? SEARCH_DEFAULT_MAX_RESULTS;
    const selection = await this.resolveProviders(dto.providerId, dto.filters);
    return this.runSelection(userId, dto, selection, maxResults);
  }

  /**
   * The Google (SERPAPI) provider a research run's Google budget governs (ADR-228): the explicit pick when it is
   * an enabled, active SERPAPI provider, else the first enabled SERPAPI provider in rank order; null when none.
   * Never throws for a missing provider (the search itself reports "no provider").
   */
  async findGoogleProvider(providerId?: string): Promise<SearchProvider | null> {
    const enabled =
      providerId === undefined
        ? await this.providerRepository.findEnabled()
        : await this.enabledPick(providerId);
    return enabled.find((provider) => isGoogleProvider(provider)) ?? null;
  }

  /** The explicitly picked provider as a one-row list, or none when it is missing, disabled or not ACTIVE. */
  private async enabledPick(providerId: string): Promise<SearchProvider[]> {
    const picked = await this.providerRepository.findById(providerId);
    return picked?.enabled === true && picked.status === 'ACTIVE' && isAskableProvider(picked)
      ? [picked]
      : [];
  }

  /**
   * Research engine (B2): the PRIMARY query, on every enabled provider exactly
   * like `execute` (ADR-210), optionally served from the Redis cache. An
   * explicit `providerId` always bypasses the cache. A Google route to nobody
   * (a Google budget of 0, ADR-228) leaves SERPAPI out of an AUTO run; an
   * explicit pick is never narrowed.
   */
  async executeCached(
    userId: string,
    dto: ExecuteSearchDto,
    useCache: boolean,
    google?: GoogleRoute,
  ): Promise<SearchExecutionResult> {
    const resolved = await this.resolveProviders(dto.providerId, dto.filters);
    const selection = this.routePrimary(resolved, dto.providerId, google);
    return this.executeSelectionCached(userId, dto, selection, useCache);
  }

  /**
   * Research engine (B2): an EXPANSION query, run only on expansion providers
   * (cost rule: `isExpansionProvider`). Null when no enabled provider qualifies;
   * the caller skips expansion with one warning. Each adapter call still
   * records its `WEB_SEARCH` unit; a cache hit records none. With a Google
   * route (ADR-228) SERPAPI is decided by the route alone, and a Google that
   * is the only provider asked is not asked at all while its breaker is open.
   */
  async executeExpansion(
    userId: string,
    dto: ExecuteSearchDto,
    useCache: boolean,
    google?: GoogleRoute,
    paid?: PaidExpansionBudget,
  ): Promise<SearchExecutionResult | null> {
    const selection = narrowToExpansionProviders(
      await this.resolveProviders(dto.providerId, dto.filters),
      google,
      paid,
    );
    return selection !== null && !(await this.googleAloneIsOpen(selection, google?.providerId))
      ? this.executeSelectionCached(userId, dto, selection, useCache)
      : null;
  }

  /**
   * One deeper Google results page of the primary query (ADR-228): the Google
   * provider alone, SerpApi `start` from `dto.start`, a full page of results,
   * its own cache entry. Null when the provider is gone or its breaker is open
   * (an open breaker skips Google like any provider). A failed page rejects;
   * the caller reports it and the run goes on.
   */
  async executeGooglePage(
    userId: string,
    dto: PagedSearchDto,
    providerId: string,
    useCache: boolean,
  ): Promise<SearchExecutionResult | null> {
    const resolved = await this.resolveProviders(dto.providerId, dto.filters);
    const candidates = resolved.candidates.filter(
      (provider) => provider.id === providerId && isGoogleProvider(provider),
    );
    const google = candidates[0];
    if (google === undefined) {
      return null;
    }
    const selection: ProviderSelection = { ...resolved, primary: google, candidates };
    if (await this.googleAloneIsOpen(selection, providerId)) {
      return null;
    }
    const page = { ...dto, maxResults: SERPAPI_RESULTS_PER_PAGE };
    return this.executeSelectionCached(userId, page, selection, useCache);
  }

  /**
   * One result page of one engine row for a Deep research job (ADR-308): that row alone, the results from
   * `dto.start` on, its own cache entry. Rejects when the row fails, so the caller can set that row aside without
   * stopping the others. The row's breaker still learns from every call; `engineIsOpen` tells the caller about it.
   */
  async executeEnginePage(
    userId: string,
    dto: PagedSearchDto,
    provider: SearchProvider,
    useCache: boolean,
  ): Promise<SearchExecutionResult> {
    const selection: ProviderSelection = {
      primary: provider,
      candidates: [provider],
      mode: ProviderSelectionMode.EXPLICIT,
      executionMode: SearchExecutionMode.EXPLICIT,
    };
    return this.executeSelectionCached(userId, dto, selection, useCache);
  }

  /** True while the row's breaker is open (it failed, ran out of credit or was rate limited, and is cooling down). */
  async engineIsOpen(providerId: string): Promise<boolean> {
    await this.health.hydrate([providerId]);
    return this.health.isOpen(providerId);
  }

  /** The primary keeps ADR-210's every-provider rule; only a Google route to nobody narrows an AUTO run. */
  private routePrimary(
    selection: ProviderSelection,
    explicit: string | undefined,
    google: GoogleRoute | undefined,
  ): ProviderSelection {
    if (google?.providerId !== null || explicit !== undefined) {
      return selection;
    }
    const narrowed = withoutGoogleProviders(selection);
    if (narrowed === null) {
      throw new BusinessException(
        'research.search.no_enabled_provider',
        ResearchErrorCode.NO_ENABLED_PROVIDER,
        HttpStatus.FAILED_DEPENDENCY,
      );
    }
    return narrowed;
  }

  /**
   * True when Google is the only provider this AUTO selection would ask and its breaker is open. The "never skip
   * everyone" guard exists so the primary search still tries a lone dead provider; a budget-added Google call
   * has no such claim and must not hammer a failing paid API (one call per page).
   */
  private async googleAloneIsOpen(
    selection: ProviderSelection,
    googleId: string | null | undefined,
  ): Promise<boolean> {
    const only = selection.candidates.length === 1 && selection.candidates[0]?.id === googleId;
    if (googleId === null || googleId === undefined || !only) {
      return false;
    }
    if (selection.executionMode !== SearchExecutionMode.AUTO_ALL) {
      return false;
    }
    await this.health.hydrate([googleId]);
    return this.health.isOpen(googleId);
  }

  private async executeSelectionCached(
    userId: string,
    dto: PagedSearchDto,
    selection: ProviderSelection,
    useCache: boolean,
  ): Promise<SearchExecutionResult> {
    const maxResults = dto.maxResults ?? SEARCH_DEFAULT_MAX_RESULTS;
    // A research search keeps more merged hits than one provider was asked for (`research.search.mergedResultsCap`);
    // a deeper Google page is one provider's own page and keeps its ask.
    const mergeCap = this.mergeCapFor(maxResults, dto.start !== undefined);
    const key =
      useCache && dto.providerId === undefined
        ? searchCacheKey(
            dto.query,
            selection.candidates.map((provider) => provider.id),
            mergeCap,
            languageFilterOf(dto.filters),
            dto.start ?? 0,
            publishedRangeOf(dto.filters),
          )
        : null;
    const cached = key === null ? null : await this.cache.read(key);
    if (cached !== null) {
      return cached;
    }
    const result = await this.runSelection(userId, dto, selection, maxResults, mergeCap);
    if (key !== null) {
      void this.cache.write(key, result);
    }
    return result;
  }

  /** The run must always leave RUNNING: the catch marks it FAILED unless a terminal state was written. */
  private async runSelection(
    userId: string,
    dto: PagedSearchDto,
    selection: ProviderSelection,
    maxResults: number,
    mergeCap: number = maxResults,
  ): Promise<SearchExecutionResult> {
    const run = await this.startRun(userId, dto, selection);
    const warnings: string[] = [];
    const attemptedProviders: string[] = [];
    const networkCallIds: string[] = [];
    const trail: [string[], string[], string[]] = [attemptedProviders, warnings, networkCallIds];
    let terminal = false;
    let entries: ProviderCallEntry[] = [];
    try {
      entries = await this.runProviders(
        selection,
        run,
        dto,
        maxResults,
        attemptedProviders,
        warnings,
        networkCallIds,
      );
      if (this.noneAnswered(entries)) {
        terminal = true;
        await this.failAllProviders(run, selection, entries, warnings, networkCallIds.length);
      }
      const result = this.assembleResult(
        selection,
        run,
        dto,
        mergeCap,
        entries,
        attemptedProviders,
        warnings,
        networkCallIds,
      );
      await this.completeRun(run, result.results, result.latencyMs);
      terminal = true;
      await this.attributeRun(run, result.providerId);
      await this.settleUsage(entries, true);
      return result;
    } catch (error) {
      await this.abandonRun(run, entries, error, terminal);
      return this.emptyUnlessBusiness(error, run, selection, dto.query, trail);
    }
  }

  /** The caller gets nothing: every unit goes back, and the run must not stay RUNNING. */
  private async abandonRun(
    run: SearchRun,
    entries: ProviderCallEntry[],
    error: unknown,
    terminal: boolean,
  ): Promise<void> {
    await this.settleUsage(entries, false);
    if (!terminal) {
      await this.failRunQuietly(run, error);
    }
  }

  /** The merged list's size: the caller's ask, or the registry cap when that is larger (research searches only). */
  private mergeCapFor(maxResults: number, singleProviderPage: boolean): number {
    if (singleProviderPage) {
      return maxResults;
    }
    const cap = readResearchSetting(
      this.settings,
      researchSettingsRegistry.settings.mergedResultsCap,
    );
    return Math.max(maxResults, cap);
  }

  private noneAnswered(entries: ProviderCallEntry[]): boolean {
    return entries.every((entry) => entry.results === null);
  }

  /** A provider's units are spent only when it answered AND the run reached the caller. */
  private async settleUsage(entries: ProviderCallEntry[], delivered: boolean): Promise<void> {
    await Promise.all(
      entries.map(async (entry) =>
        entry.lease?.settle(delivered && entry.results !== null ? 'CONSUME' : 'RELEASE'),
      ),
    );
  }

  /** A business error propagates; anything else degrades to an empty result. */
  private emptyUnlessBusiness(
    error: unknown,
    run: SearchRun,
    selection: ProviderSelection,
    query: string,
    [attemptedProviders, warnings, networkCallIds]: [string[], string[], string[]],
  ): SearchExecutionResult {
    if (error instanceof BusinessException) {
      throw error;
    }
    return this.buildEmptyResult(
      run,
      selection,
      query,
      attemptedProviders,
      warnings,
      networkCallIds,
    );
  }

  private startRun(
    userId: string,
    dto: ExecuteSearchDto,
    selection: ProviderSelection,
  ): Promise<SearchRun> {
    return this.runRepository.create({
      provider: { connect: { id: selection.primary.id } },
      userId,
      query: dto.query,
      status: SearchRunStatus.RUNNING,
      filters: (dto.filters ?? {}) as Prisma.InputJsonValue,
    });
  }

  /**
   * Every provider was already tried exactly once, in parallel. There is no
   * second round: it would double the calls and the metered units.
   */
  private async failAllProviders(
    run: SearchRun,
    selection: ProviderSelection,
    entries: ProviderCallEntry[],
    warnings: string[],
    searchRequestCount: number,
  ): Promise<never> {
    await this.rethrowPlanRefusal(run, entries);
    const message = warnings.at(-1) ?? 'Unknown error';
    this.logger.warn(`Search failed for run ${run.id}: ${message}`);
    await this.failRun(run, message);
    throw new BusinessException(
      'research.search.execution_failed',
      ResearchErrorCode.SEARCH_FAILED,
      HttpStatus.BAD_GATEWAY,
      {
        providerId: selection.primary.id,
        message,
        providers: entries.map((entry) => entry.outcome),
        // How many requests left the service: 0 means nothing was sent, so nothing can be billed.
        searchRequestCount,
      },
    );
  }

  /** When the plan stopped every provider that was asked, the caller is told so, not "search failed". */
  private async rethrowPlanRefusal(run: SearchRun, entries: ProviderCallEntry[]): Promise<void> {
    const refusal = entries.find((entry) => entry.refusal !== null)?.refusal ?? null;
    const onlyThePlan = entries.every(
      (entry) => entry.refusal !== null || entry.outcome.status === SearchProviderRunStatus.SKIPPED,
    );
    if (refusal !== null && onlyThePlan) {
      await this.failRun(run, describeFetchFailure(refusal));
      throw refusal;
    }
  }

  /**
   * Every candidate at once; resolves only when ALL of them have settled
   * (success, failure, or their own timeout). No quorum, no early return: the
   * model must not start answering before every provider has answered or timed
   * out. `callProvider` never rejects, so Promise.all here is allSettled.
   */
  private async runProviders(
    selection: ProviderSelection,
    run: SearchRun,
    dto: PagedSearchDto,
    maxResults: number,
    attemptedProviders: string[],
    warnings: string[],
    networkCallIds: string[],
  ): Promise<ProviderCallEntry[]> {
    if (selection.executionMode === SearchExecutionMode.AUTO_ALL) {
      await this.health.hydrate(selection.candidates.map((provider) => provider.id));
    }
    const callable = this.selectCallable(selection);
    return Promise.all(
      selection.candidates.map(async (provider): Promise<ProviderCallEntry> => {
        if (!callable.has(provider.id)) {
          const outcome = this.buildOutcome(provider, SearchProviderRunStatus.SKIPPED, 0, 0, {
            code: ResearchErrorCode.PROVIDER_UNAVAILABLE,
          });
          this.observe(run, outcome);
          warnings.push(`Provider ${provider.name} skipped: circuit open`);
          return {
            provider,
            outcome,
            results: null,
            providerWarnings: [],
            lease: null,
            refusal: null,
          };
        }
        const request = this.adapterRequest(provider, dto, maxResults);
        if (await this.isOverDailyCap(provider, firstCallBilledPages(provider, request))) {
          return this.cappedEntry(provider, run, warnings);
        }
        attemptedProviders.push(provider.name);
        return this.callProvider(provider, run, request, networkCallIds, warnings);
      }),
    );
  }

  /**
   * A paid call is taken from its vendor's share of the day before it is sent (never for a cached answer), once per
   * page the vendor bills. With no counter to take from, a paid row is not asked.
   */
  private async isOverDailyCap(provider: SearchProvider, billedPages: number): Promise<boolean> {
    return (
      isPaidSearchProvider(provider) &&
      (await this.dailyBudget?.tryTake(provider, new Date(), billedPages)) !== true
    );
  }

  private adapterRequest(
    provider: SearchProvider,
    dto: PagedSearchDto,
    maxResults: number,
  ): SearchRequest {
    return {
      query: dto.query,
      maxResults: Math.min(maxResults, PROVIDER_RESULTS_CEILING.get(provider.kind) ?? maxResults),
      filters: dto.filters,
      ...(dto.start === undefined ? {} : { start: dto.start }),
    };
  }

  /** The row is not asked: no unit is held and its breaker learns nothing. */
  private cappedEntry(
    provider: SearchProvider,
    run: SearchRun,
    warnings: string[],
  ): ProviderCallEntry {
    this.health.abandonProbe(provider.id);
    const outcome = this.buildOutcome(provider, SearchProviderRunStatus.SKIPPED, 0, 0, {
      code: ResearchErrorCode.PROVIDER_DAILY_CAP_REACHED,
    });
    this.observe(run, outcome);
    warnings.push(`Provider ${provider.name} skipped: daily limit reached`);
    return { provider, outcome, results: null, providerWarnings: [], lease: null, refusal: null };
  }

  /**
   * AUTO only: providers whose breaker is open are skipped so a dead one stops
   * costing every search its full timeout. Never skips everyone: if every
   * breaker is open the search still tries them all (availability over speed).
   */
  private selectCallable(selection: ProviderSelection): Set<string> {
    const all = new Set(selection.candidates.map((provider) => provider.id));
    if (selection.executionMode === SearchExecutionMode.EXPLICIT) {
      return all;
    }
    if (selection.candidates.every((provider) => this.health.isOpen(provider.id))) {
      return all;
    }
    const callable = new Set<string>();
    for (const provider of selection.candidates) {
      if (this.health.allow(provider.id)) {
        callable.add(provider.id);
      }
    }
    return callable;
  }

  /** One provider, bounded by its own timeout. Never rejects. */
  private async callProvider(
    provider: SearchProvider,
    run: SearchRun,
    request: SearchRequest,
    networkCallIds: string[],
    warnings: string[],
  ): Promise<ProviderCallEntry> {
    const started = Date.now();
    const boundMs = this.boundFor(provider);
    const lease = this.leaseFor(run, provider);
    try {
      const adapter = this.adapterFactory.getAdapter(provider.kind);
      const context = await this.buildMeteredContext(provider, lease, networkCallIds);
      context.timeoutMs = boundMs;
      const call = adapter.search(request, context);
      const response = await this.awaitBounded(call, boundMs);
      const results = this.applyDomainPolicy(response.results, provider);
      this.health.recordSuccess(provider.id);
      const outcome = this.buildOutcome(
        provider,
        SearchProviderRunStatus.OK,
        Date.now() - started,
        results.length,
      );
      this.observe(run, outcome);
      const providerWarnings = response.warnings ?? [];
      return { provider, outcome, results, providerWarnings, lease, refusal: null };
    } catch (error) {
      return this.caughtEntry(provider, run, error, Date.now() - started, lease, warnings);
    }
  }

  private leaseFor(run: SearchRun, provider: SearchProvider): ResearchUsageLease {
    const requestIdPrefix = `${run.id}:${provider.id}`;
    return new ResearchUsageLease(
      this.researchUsage,
      run.userId,
      'WEB_SEARCH',
      requestIdPrefix,
      (units) =>
        this.spend?.record(
          run.userId,
          ResearchSpendKind.SEARCH,
          units,
          provider.kind,
          provider.costMicroUsdPerCall ?? null,
        ),
      { kind: provider.kind, costMicroUsdPerCall: provider.costMicroUsdPerCall },
    );
  }

  private caughtEntry(
    provider: SearchProvider,
    run: SearchRun,
    error: unknown,
    latencyMs: number,
    lease: ResearchUsageLease,
    warnings: string[],
  ): ProviderCallEntry {
    return isAllowanceRefusal(error)
      ? this.refusedEntry(provider, run, error, lease, warnings)
      : { ...this.failedEntry(provider, run, error, latencyMs, warnings), lease };
  }

  /** The plan stopped this call before it reached the provider: its breaker learns nothing. */
  private refusedEntry(
    provider: SearchProvider,
    run: SearchRun,
    refusal: BusinessException,
    lease: ResearchUsageLease,
    warnings: string[],
  ): ProviderCallEntry {
    this.health.abandonProbe(provider.id);
    const outcome = this.buildOutcome(provider, SearchProviderRunStatus.SKIPPED, 0, 0, {
      code: ResearchErrorCode.PLAN_FEATURE_DISABLED,
    });
    this.observe(run, outcome);
    warnings.push(`Provider ${provider.name} skipped: ${describeFetchFailure(refusal)}`);
    return { provider, outcome, results: null, providerWarnings: [], lease, refusal };
  }

  /**
   * Awaits the adapter call; a timer rejects it after `boundMs`. If the timer
   * wins, the adapter promise may still reject later: swallow it so it cannot
   * surface as an unhandled rejection.
   */
  private async awaitBounded<T>(call: Promise<T>, boundMs: number): Promise<T> {
    call.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        call,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new SearchProviderTimeoutError(boundMs));
          }, boundMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  private failedEntry(
    provider: SearchProvider,
    run: SearchRun,
    error: unknown,
    latencyMs: number,
    warnings: string[],
  ): ProviderCallEntry {
    const classified = classifySearchError(error);
    this.health.recordFailure(provider.id, httpStatusOf(error));
    // A vendor that says it is out of credit is left out until an admin clears it; the search goes on without it.
    void this.credit?.onSearchFailure(provider, error);
    const outcome = this.buildOutcome(provider, classified.status, latencyMs, 0, {
      code: classified.code,
    });
    this.observe(run, outcome);
    // A timeout reads the same whoever raised it (our bound or the adapter's own signal): fixed text.
    // The raw text can quote the key, so neither the log nor the stored warning carries it.
    this.logger.warn(
      `search.provider_error provider=${provider.name} ${describeSecretBearingFailureForLog(error)}`,
    );
    warnings.push(
      classified.status === SearchProviderRunStatus.TIMEOUT
        ? `Provider ${provider.name} did not answer in time and was left out of this search.`
        : `Provider ${provider.name} failed: ${describeFetchFailure(error)}`,
    );
    return {
      provider,
      outcome,
      results: null,
      providerWarnings: [],
      lease: null,
      refusal: null,
    };
  }

  /** The provider's own timeout, never past the ceiling: a picked provider too (chat waits 60 s). */
  private boundFor(provider: SearchProvider): number {
    const own = provider.timeoutMs;
    const valid = Number.isFinite(own) && own > 0 ? own : SEARCH_DEFAULT_TIMEOUT_MS;
    return Math.min(
      valid,
      readResearchSetting(this.settings, researchSettingsRegistry.settings.searchAutoCeilingMs),
    );
  }

  private buildOutcome(
    provider: SearchProvider,
    status: SearchProviderRunStatus,
    latencyMs: number,
    resultCount: number,
    failure?: { code: ResearchErrorCode },
  ): SearchProviderOutcome {
    return {
      name: provider.name,
      kind: String(provider.kind),
      status,
      latencyMs,
      resultCount,
      errorCode: failure?.code ?? null,
      google: isGoogleProvider(provider),
    };
  }

  /** One structured line and one counter per provider per search. No secrets, no error bodies. */
  private observe(run: SearchRun, outcome: SearchProviderOutcome): void {
    this.health.count(outcome.name, outcome.status);
    this.metrics?.recordProviderCall(outcome.kind, outcome.status, outcome.latencyMs);
    this.logger.log(
      `search.provider run=${run.id} provider=${outcome.name} kind=${outcome.kind} status=${outcome.status} latencyMs=${String(outcome.latencyMs)} results=${String(outcome.resultCount)} code=${outcome.errorCode ?? 'none'}`,
    );
  }

  private assembleResult(
    selection: ProviderSelection,
    run: SearchRun,
    dto: ExecuteSearchDto,
    maxResults: number,
    entries: ProviderCallEntry[],
    attemptedProviders: string[],
    warnings: string[],
    networkCallIds: string[],
  ): SearchExecutionResult {
    const contributing = entries.filter((entry) => entry.results !== null);
    const explicit = selection.executionMode === SearchExecutionMode.EXPLICIT;
    this.collectProviderWarnings(contributing, explicit, warnings);
    const results = this.mergeResults(contributing, explicit, maxResults);
    if (contributing.length > 1) {
      warnings.push(
        `Combined results from ${String(contributing.length)} providers: ${contributing
          .map((entry) => entry.provider.name)
          .join(', ')}`,
      );
    }
    // Attribute the run to a provider that actually answered. Naming the
    // primary when it failed and another supplied every result would hide the
    // outage behind a healthy-looking run; `fallbackUsed` is what tells an
    // operator the preferred provider is not working.
    const primaryContributed = contributing.some(
      (entry) => entry.provider.id === selection.primary.id,
    );
    const attributed = primaryContributed ? selection.primary : contributing[0]?.provider;
    return {
      runId: run.id,
      providerId: attributed?.id ?? selection.primary.id,
      providerName: attributed?.name ?? selection.primary.name,
      providerKind: attributed?.kind ?? selection.primary.kind,
      selectionMode: selection.mode,
      mode: selection.executionMode,
      providers: entries.map((entry) => entry.outcome),
      fallbackUsed: !primaryContributed,
      attemptedProviders,
      searchRequestCount: networkCallIds.length,
      query: dto.query,
      results,
      latencyMs: Math.max(0, ...entries.map((entry) => entry.outcome.latencyMs)),
      warnings,
    };
  }

  private collectProviderWarnings(
    contributing: ProviderCallEntry[],
    explicit: boolean,
    warnings: string[],
  ): void {
    for (const entry of contributing) {
      for (const warning of entry.providerWarnings) {
        warnings.push(explicit ? warning : `${entry.provider.name}: ${warning}`);
      }
    }
  }

  /**
   * EXPLICIT keeps the provider's own scores and order; AUTO re-scores by rank
   * so providers with different score scales are comparable.
   */
  private mergeResults(
    contributing: ProviderCallEntry[],
    explicit: boolean,
    maxResults: number,
  ): SearchExecutionResult['results'] {
    if (explicit) {
      return contributing[0]?.results ?? [];
    }
    return mergeProviderResults(
      contributing.map((entry) => ({
        provider: entry.provider.name,
        results: entry.results ?? [],
      })),
    ).slice(0, maxResults);
  }

  private async attributeRun(run: SearchRun, providerId: string): Promise<void> {
    if (providerId !== run.providerId) {
      await this.runRepository.update(run.id, { provider: { connect: { id: providerId } } });
    }
  }

  /** Every billed page of a network request first holds one unit; a refused request is never sent. */
  private async buildMeteredContext(
    provider: SearchProvider,
    lease: ResearchUsageLease,
    networkCallIds: string[],
  ): Promise<SearchAdapterContext> {
    const baseContext = await this.providerService.buildContext(provider);
    let isFirstCall = true;
    return {
      ...baseContext,
      onNetworkCall: async (billedPages?: number): Promise<void> => {
        // The first call was taken from the vendor's day before the adapter ran.
        if (!isFirstCall && billedPages !== undefined) {
          await this.takeLaterPages(provider, billedPages);
        }
        isFirstCall = false;
        await this.holdBilledPages(billedPages ?? 1, lease, networkCallIds);
      },
      onNetworkCallUnpaid: (): void => paidRequestGate()?.unpaid(),
    };
  }

  private async takeLaterPages(provider: SearchProvider, billedPages: number): Promise<void> {
    if (await this.isOverDailyCap(provider, billedPages)) {
      throw new Error('daily limit reached');
    }
  }

  /** One gate ticket and one unit per billed page, all before the request leaves; none of it counts if one is refused. */
  private async holdBilledPages(
    billedPages: number,
    lease: ResearchUsageLease,
    networkCallIds: string[],
  ): Promise<void> {
    const tickets: PaidRequestTicket[] = [];
    const callIds: string[] = [];
    try {
      for (let page = 0; page < billedPages; page += 1) {
        const ticket = await paidRequestGate()?.open();
        if (ticket !== undefined) {
          tickets.push(ticket);
        }
        callIds.push(await lease.take());
      }
    } catch (error) {
      await Promise.all(tickets.map(async (ticket) => ticket.notSent()));
      throw error;
    }
    networkCallIds.push(...callIds);
    for (const ticket of tickets) {
      ticket.sent();
    }
  }

  private buildEmptyResult(
    run: SearchRun,
    selection: ProviderSelection,
    query: string,
    attemptedProviders: string[],
    warnings: string[],
    networkCallIds: string[],
  ): SearchExecutionResult {
    return {
      runId: run.id,
      providerId: selection.primary.id,
      providerName: selection.primary.name,
      providerKind: selection.primary.kind,
      selectionMode: selection.mode,
      mode: selection.executionMode,
      providers: [],
      fallbackUsed: attemptedProviders.length > 1,
      attemptedProviders,
      searchRequestCount: networkCallIds.length,
      query,
      results: [],
      latencyMs: 0,
      warnings,
    };
  }

  async getRun(id: string, userId: string): Promise<SearchRun> {
    const run = await this.runRepository.findById(id, userId);
    if (run === null) {
      throw new EntityNotFoundException('SearchRun', id);
    }
    return withSafeErrorMessage(run);
  }

  async listRuns(userId: string, limit: number): Promise<SearchRun[]> {
    const runs = await this.runRepository.listByUser(userId, limit);
    return runs.map((run) => withSafeErrorMessage(run));
  }

  private async resolveProviders(
    providerId?: string,
    filters?: Record<string, unknown>,
  ): Promise<ProviderSelection> {
    if (providerId !== undefined) {
      const provider = await this.providerRepository.findById(providerId);
      if (provider === null) {
        throw new EntityNotFoundException('SearchProvider', providerId);
      }
      this.assertEnabled(provider);
      return {
        primary: provider,
        candidates: [provider],
        mode: ProviderSelectionMode.EXPLICIT,
        executionMode: SearchExecutionMode.EXPLICIT,
      };
    }

    const enabled = await this.providerRepository.findEnabled();
    if (enabled.length === 0) {
      throw new BusinessException(
        'research.search.no_enabled_provider',
        ResearchErrorCode.NO_ENABLED_PROVIDER,
        HttpStatus.FAILED_DEPENDENCY,
      );
    }

    const ranked = [...enabled].sort(
      (left, right) => this.scoreProvider(right, filters) - this.scoreProvider(left, filters),
    );
    const primary = ranked[0];
    if (primary === undefined) {
      throw new BusinessException(
        'research.search.no_enabled_provider',
        ResearchErrorCode.NO_ENABLED_PROVIDER,
        HttpStatus.FAILED_DEPENDENCY,
      );
    }
    return {
      primary,
      candidates: ranked,
      mode: ProviderSelectionMode.AUTO,
      executionMode: SearchExecutionMode.AUTO_ALL,
    };
  }

  private scoreProvider(provider: SearchProvider, filters?: Record<string, unknown>): number {
    const workflow = this.extractWorkflow(filters);
    return providerScore(provider, workflow.includes('FETCH') || workflow.includes('EXTRACT'));
  }

  private extractWorkflow(filters?: Record<string, unknown>): string {
    const value = filters
      ? Object.entries(filters).find(([k]) => k === 'researchWorkflow')?.[1]
      : undefined;
    return typeof value === 'string' ? value : '';
  }

  private assertEnabled(provider: SearchProvider): void {
    if (
      !provider.enabled ||
      provider.status !== 'ACTIVE' ||
      !isAskableProvider(provider) ||
      isJobOnlyProvider(provider)
    ) {
      throw new BusinessException(
        'research.search.provider_disabled',
        ResearchErrorCode.PROVIDER_DISABLED,
        HttpStatus.FAILED_DEPENDENCY,
        { providerId: provider.id, status: provider.status },
      );
    }
  }

  private applyDomainPolicy(results: SearchResult[], provider: SearchProvider): SearchResult[] {
    return results.filter((item) => {
      const outcome = evaluateDomainPolicy(
        item.url,
        provider.allowlistDomains,
        provider.blocklistDomains,
      ).outcome;
      return outcome === DomainPolicyOutcome.ALLOWED;
    });
  }

  private async completeRun(
    run: SearchRun,
    results: SearchResult[],
    latencyMs: number,
  ): Promise<void> {
    await this.runRepository.update(run.id, {
      status: SearchRunStatus.COMPLETED,
      resultCount: results.length,
      results: toInputJson(results),
      latencyMs,
      completedAt: new Date(),
    });
  }

  /** Terminal-state write on an error path: must never throw over the original error. */
  private async failRunQuietly(run: SearchRun, error: unknown): Promise<void> {
    try {
      await this.failRun(run, describeFetchFailure(error));
    } catch (failure) {
      this.logger.error(
        `Could not mark search run ${run.id} FAILED: ${failure instanceof Error ? failure.message : 'unknown'}`,
      );
    }
  }

  private async failRun(run: SearchRun, errorMessage: string): Promise<void> {
    await this.runRepository.update(run.id, {
      status: SearchRunStatus.FAILED,
      errorMessage,
      completedAt: new Date(),
    });
  }
}
