import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  describeErrorForLog,
  describeFetchFailure,
} from '../../../common/utilities/describe-fetch-failure.utility';
import {
  readResearchTunables,
  type ResearchTunables,
} from '../../tunable-settings/utilities/research-tunables.utility';
import { isUsableProviderText, pageFromProviderText } from '../utilities/provider-content.utility';
import { CRAWL_SITE_CONCURRENCY } from '../../../common/constants/crawl.constants';
import { DIRECT_FETCH_CONFIDENCE } from '../../../common/constants/url-detection.constants';
import { clampSearchQuery } from '../../../common/utilities/search-query.utility';
import { detectUrlsInText } from '../../../common/utilities/url-detection.utility';
import { purposeOfRequestedUrl } from '../utilities/user-link-purpose.utility';
import { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import { ResearchRunStatus } from '../../../common/enums/research-run-status.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { FetchService } from '../../fetch/services/fetch.service';
import { ExtractionProfile } from '../../scrape/enums/extraction-profile.enum';
import { ScrapeService } from '../../scrape/services/scrape.service';
import { SearchExecutionService } from '../../search/services/search-execution.service';
import { ResearchRunRepository } from '../repositories/research-run.repository';
import { ResearchUsageService } from '../../../common/services/research-usage.service';
import { ResearchEvidenceStoreService } from '../services/research-evidence-store.service';
import { ResearchRunGovernorService } from '../../governance/services/research-run-governor.service';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import type { ResearchRunGrant } from '../../governance/types/research-governance.types';
import {
  buildEvidenceBundle,
  fetchProvenanceOf,
  platformFieldsOf,
  pushFetchToolMarker,
  searchResultToEvidence,
  traceEntry,
} from '../utilities/evidence-builder.utility';
import { hostLaneKey, runFetchBatch } from '../utilities/fetch-batch.utility';
import { canonicalUrlKey, selectFetchTargets } from '../utilities/fetch-targets.utility';
import { FetchPhaseState } from '../utilities/fetch-phase-state.utility';
import { googleCountsOf } from '../utilities/google-budget.utility';
import { ResearchRunState } from '../utilities/research-run-state.utility';
import { withValidation } from '../../validation/utilities/bundle-validation.utility';
import { ClaimModelOutcome } from '../../validation/enums/claim-model-outcome.enum';
import { topicTokensOf } from '../../validation/utilities/research-text.utility';
import {
  CAPTION_FETCH_TIMEOUT_MS,
  CAPTION_MIN_DEPTH,
  PAGE_PHASE_MIN_BUDGET_MS,
} from '../../../common/constants/media-research.constants';
import { EXTRACTION_TIME_UP_REASON } from '../../../common/constants/research-run-budget.constants';
import { waitAtMost } from '../../../common/utilities/wait-at-most.utility';
import {
  extractionDeadlineAt,
  firstWaveBudgetMs,
  pagePhaseBudgetMs,
} from '../utilities/run-time-budget.utility';
import { FetchPurpose } from '../../fetch/enums/fetch-purpose.enum';
import { attachCaptions } from '../utilities/captions-reader.utility';
import { frontierHitOf, frontierShareOf, pickFrontier } from '../utilities/crawl-frontier.utility';
import type {
  FrontierInput,
  FrontierRunLog,
  PageLinks,
  PageWaveInput,
  PageWaveResult,
} from '../types/media-frontier.types';
import type { EvidenceValidation, ModelClaimPair } from '../../validation/types/validation.types';
import { ClaimModelAssessmentManager } from '../../validation/managers/claim-model-assessment.manager';
import { MediaSpeechService } from '../../media/services/media-speech.service';
import type { SpeechRun } from '../../media/types/media-speech.types';
import { MultiQuerySearchManager } from './multi-query-search.manager';
import { SEARCH_FAILED_TRACE_DETAIL } from '../constants/search-failure.constants';
import { isTotalSearchFailure, searchFailureWarning } from '../utilities/search-failure.utility';
import { BusinessException } from '../../../common/errors/business.exception';
import type { SearchExecutionResult } from '../../search/types/search-execution-result.types';
import { SiteAuditManager } from './site-audit.manager';
import { SiteCrawlManager } from './site-crawl.manager';
import type { ExecuteResearchDto } from '../dto/execute-research.dto';
import type { Prisma, ResearchRun } from '../../../generated/prisma';
import type {
  EvidenceBundle,
  EvidenceItem,
  ResearchTraceEntry,
} from '../types/evidence-bundle.types';
import type { FetchBatchOutcome } from '../types/fetch-batch.types';
import type { FetchResult } from '../../fetch/types/fetch.types';
import type { FeatureSettlementOutcome } from '@claw/shared-entitlements';
import type { ExtractionHold } from '../../../common/types/research-usage.types';
import { pushOnce } from '../../../common/utilities/push-once.utility';

@Injectable()
export class ResearchManager {
  private readonly logger = new Logger(ResearchManager.name);

  constructor(
    private readonly runs: ResearchRunRepository,
    private readonly searchService: SearchExecutionService,
    private readonly fetchService: FetchService,
    private readonly scrapeService: ScrapeService,
    private readonly researchUsage: ResearchUsageService,
    private readonly siteCrawlManager: SiteCrawlManager,
    private readonly siteAuditManager: SiteAuditManager,
    private readonly multiQuerySearch: MultiQuerySearchManager,
    private readonly evidenceStore: ResearchEvidenceStoreService,
    @Optional() private readonly governor?: ResearchRunGovernorService,
    @Optional() private readonly spend?: ResearchSpendService,
    @Optional() private readonly speech?: MediaSpeechService,
    @Optional() private readonly claimModel?: ClaimModelAssessmentManager,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async run(userId: string, dto: ExecuteResearchDto): Promise<ResearchRun> {
    // Counted from here, so admission time comes out of the same budget the caller waits for.
    // The registry numbers are read once, here, so one run never sees two values of one key.
    const tunables = readResearchTunables(this.settings);
    const workDeadlineAt = Date.now() + tunables.runWorkDeadlineMs;
    const run = await this.runs.create({
      userId,
      requestedModel: dto.requestedModel,
      requestedProvider: dto.requestedProvider,
      workflow: dto.workflow,
      intent: dto.intent,
      status: ResearchRunStatus.RUNNING,
      ...(dto.threadId === undefined ? {} : { threadId: dto.threadId }),
    });

    // Plan B8: the depth and monthly bounds of the plan are applied here, the one
    // path every caller takes, before anything is searched.
    const work = (grant: ResearchRunGrant): Promise<ResearchRun> =>
      this.execute(userId, run.id, grant, workDeadlineAt, tunables);
    return this.governor === undefined
      ? work({ dto, budget: null, warnings: [] })
      : this.governor.govern(userId, run.id, dto, work);
  }

  /** The run itself, with the request and depth budget the admission step granted. */
  private async execute(
    userId: string,
    runId: string,
    grant: ResearchRunGrant,
    workDeadlineAt: number,
    tunables: ResearchTunables,
  ): Promise<ResearchRun> {
    const { dto } = grant;
    const trace: ResearchTraceEntry[] = [];
    const warnings: string[] = [...grant.warnings];
    const toolsUsed: string[] = [];
    const items: EvidenceItem[] = [];
    // Research engine B1+B2: identity of today's pipeline unless the request
    // sent an engine field (threadId, queries, languages, depth, round, excludeUrls).
    const state = new ResearchRunState(dto, Date.now(), grant.budget, workDeadlineAt, tunables);

    try {
      // A URL the user wrote is opened FIRST and on its own terms. It used to
      // reach the search engine as a keyword, so the page a person explicitly
      // named was fetched only if the engine happened to return it. A URL read
      // earlier in this turn (`excludeUrls`) is not opened again.
      const requestedUrls = detectUrlsInText(dto.intent).filter((url) => !state.excludes(url));

      // A recording the USER linked is read by speech to text beside the run (ADR-251),
      // never by the page reader. Nothing research finds later can enter here.
      const speech = this.startSpeech(userId, runId, dto, requestedUrls, state);

      // SITE_CRAWL has no search step at all: it needs the URL to crawl and
      // nothing else, and none of the search/fetch/extract pipeline below
      // applies to it.
      const outcome =
        dto.workflow === ResearchWorkflowKind.SITE_CRAWL
          ? this.runSiteCrawl(userId, speech, dto, runId, trace, toolsUsed, warnings, items)
          : this.runSearchFamily(
              userId,
              dto,
              runId,
              requestedUrls,
              state,
              trace,
              toolsUsed,
              warnings,
              speech,
            );
      return await outcome;
    } catch (error) {
      const message = describeFetchFailure(error);
      this.logger.warn(`Research run ${runId} failed: ${describeErrorForLog(error)}`);
      trace.push(traceEntry('run.failed', 'error', null, message));
      return this.failRun(runId, trace, message);
    }
  }

  /**
   * SEARCH_ONLY / SEARCH_THEN_FETCH / SEARCH_FETCH_EXTRACT: search, open pages,
   * extract, then complete the run, log its counters and store its sources.
   */
  private async runSearchFamily(
    userId: string,
    dto: ExecuteResearchDto,
    runId: string,
    requestedUrls: string[],
    state: ResearchRunState,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    speech: SpeechRun,
  ): Promise<ResearchRun> {
    const items: EvidenceItem[] = [];
    const phase = new FetchPhaseState();
    // The pasted-URL fetch and the search call are independent, so they run
    // side by side (ADR-211); the hits are fetched the moment search returns,
    // without waiting for the pasted URLs to finish. Thread memory loads
    // alongside them (never rejects; nothing to load without a threadId).
    const memory = this.loadThreadMemory(userId, dto, state);
    const directPromise = this.runDirectFetch(
      userId,
      speech.pageUrls,
      dto,
      trace,
      toolsUsed,
      warnings,
      phase,
      state.tunables,
    );
    const search = await this.runSearch(userId, dto, state, trace, toolsUsed, warnings);
    const hits = state.keptHits(search.items, dto.maxResults);
    await memory;
    if (this.needsFetch(dto.workflow)) {
      // A hit for a pasted URL is the same page, never fetched twice: the direct
      // fetch has the better provenance.
      const pasted = new Set(requestedUrls.map((url) => canonicalUrlKey(url)));
      const searchTargets = search.items.filter((item) => !pasted.has(canonicalUrlKey(item.url)));
      const { direct, fetch, deadlineAt } = await this.fetchPageWaves(
        userId,
        dto,
        { directPromise, searchTargets, requestedUrls },
        state,
        { trace, toolsUsed, warnings, phase },
      );
      const fresh = this.dropDuplicatePages(direct.items, fetch.items, trace, state);
      const pages = [...direct.items, ...fresh];
      state.noteDirect(direct.items);
      state.notePagesRead(pages);
      items.push(...direct.items, ...state.withoutReadHits(hits, pages), ...fresh);
      const rawByUrl = new Map([...direct.rawByUrl, ...fetch.rawByUrl]);
      await this.enrichPages(userId, runId, { pages, rawByUrl }, dto, state, {
        trace,
        toolsUsed,
        warnings,
        phase,
        deadlineAt,
      });
    } else {
      const { items: pasted } = await directPromise;
      state.noteDirect(pasted);
      state.notePagesRead(pasted);
      items.push(...pasted, ...hits);
    }
    state.noteDirect(await this.addTranscript(speech, items, warnings, toolsUsed));
    items.push(...state.threadExtras(dto.intent, items));
    if (search.failure !== undefined && items.length === 0) {
      // The search failed outright and nothing else produced evidence: the run fails as it always did.
      throw search.failure;
    }

    const bundle = this.finalize(
      dto,
      search.providerSelection,
      state.annotate(items),
      warnings,
      toolsUsed,
      state.maxItemsFor(items, dto.maxPages),
    );
    const unchecked = { ...bundle, ...phase.bundleFields(), ...state.bundleFields(items) };
    const validated = await this.checkEvidence(userId, runId, dto, state, unchecked, items, trace);
    const completed = await this.completeRun(runId, validated, trace);
    this.logRun(state, items);
    const { items: stored, validation } = validated;
    this.persistSources(userId, dto, runId, stored, state.directKeys, validation);
    return completed;
  }

  /** The two log lines of a search run: counts only, never a query or user text. */
  private logRun(state: ResearchRunState, items: readonly EvidenceItem[]): void {
    this.logger.log(state.logLine(items));
    this.logger.log(state.googleLogLine());
  }

  async getRun(id: string, userId: string): Promise<ResearchRun | null> {
    return this.runs.findById(id, userId);
  }

  async listRuns(userId: string, limit: number): Promise<ResearchRun[]> {
    return this.runs.listByUser(userId, limit);
  }

  /**
   * SITE_CRAWL short-circuits the rest of `run()`: it has no search provider,
   * so `providerSelection` reports `ProviderSelectionMode.NONE` rather than
   * inventing one.
   */
  private async runSiteCrawl(
    userId: string,
    speech: SpeechRun,
    dto: ExecuteResearchDto,
    runId: string,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    items: EvidenceItem[],
  ): Promise<ResearchRun> {
    const requestedUrls = speech.pageUrls;
    if (requestedUrls.length === 0 && !speech.claimed) {
      warnings.push('Crawl requested but the message contained no URL to crawl.');
    } else {
      // EVERY url in the message, not just the first. A message that names
      // three pages is asking about three pages; crawling only one and
      // answering confidently from it is worse than saying nothing about the
      // other two.
      //
      // Different sites crawl in parallel (ADR-211): each crawl already fans out
      // across its own pages, and the process-wide worker cap in SiteCrawlManager
      // keeps sites x workers bounded. URLs of the SAME host stay serial, so one
      // host is never hit by two crawls at once. Results merge in URL order.
      const crawls = await runFetchBatch(requestedUrls, {
        urlOf: (url) => url,
        worker: (crawlUrl) =>
          this.siteCrawlManager.crawl(
            userId,
            crawlUrl,
            trace,
            toolsUsed,
            warnings,
            dto.correlationId,
            dto.maxPages,
            dto.intent,
            undefined,
            dto.render,
            purposeOfRequestedUrl(crawlUrl, dto.userLinkUrls),
          ),
        concurrency: CRAWL_SITE_CONCURRENCY,
        deadlineMs: null,
      });
      for (const crawl of crawls) {
        if (crawl.status === 'OK' && crawl.value !== undefined) {
          items.push(...crawl.value);
        } else {
          warnings.push(`Could not crawl ${crawl.url}: ${crawl.error ?? crawl.status}`);
        }
      }
    }
    await this.addTranscript(speech, items, warnings, toolsUsed);
    const bundle = this.finalize(
      dto,
      {
        providerId: null,
        providerName: null,
        providerKind: null,
        selectionMode: ProviderSelectionMode.NONE,
        fallbackUsed: false,
        attemptedProviders: [],
      },
      items,
      warnings,
      toolsUsed,
    );
    // Computed from `bundle.items`, AFTER truncation/dedup — never from the
    // pre-bundle `items` array, so a finding can never cite an id that was
    // trimmed out of the bundle it ends up living in.
    // A transcript is not a page of the site, so the site audit never judges it.
    const auditFindings = this.siteAuditManager.analyze(
      bundle.items.filter((item) => item.media?.kind !== 'speech'),
    );
    const completed = await this.completeRun(
      runId,
      auditFindings.length > 0 ? { ...bundle, auditFindings } : bundle,
      trace,
    );
    this.persistSources(userId, dto, runId, bundle.items, new Set());
    return completed;
  }

  /** Speech to text for the user's linked recording (ADR-251), or every address to the page reader. */
  private startSpeech(
    userId: string,
    runId: string,
    dto: ExecuteResearchDto,
    writtenUrls: string[],
    state: ResearchRunState,
  ): SpeechRun {
    return (
      this.speech?.start({
        userId,
        runId,
        dto,
        writtenUrls,
        excludes: (url) => state.excludes(url),
        workDeadlineAt: state.workDeadlineAt,
      }) ?? {
        claimed: false,
        pageUrls: writtenUrls,
        collect: () => Promise.resolve({ item: null, warnings: [], toolsUsed: [] }),
      }
    );
  }

  /** Adds the transcript, or the sentence saying why there is none. Never rejects. */
  private async addTranscript(
    speech: SpeechRun,
    items: EvidenceItem[],
    warnings: string[],
    toolsUsed: string[],
  ): Promise<EvidenceItem[]> {
    const result = await speech.collect();
    warnings.push(...result.warnings);
    toolsUsed.push(...result.toolsUsed);
    const spoken = result.item === null ? [] : [result.item];
    items.push(...spoken);
    return spoken;
  }

  /** Thread memory (B1): this user's sources for this thread, last 24 h. Never rejects. */
  private async loadThreadMemory(
    userId: string,
    dto: ExecuteResearchDto,
    state: ResearchRunState,
  ): Promise<void> {
    if (dto.threadId === undefined) {
      return;
    }
    const now = new Date();
    state.attachMemory(await this.evidenceStore.loadThreadSources(userId, dto.threadId, now), now);
  }

  /** Evidence store (B1): one row per bundle item, fire-and-forget; never fails the run. */
  private persistSources(
    userId: string,
    dto: ExecuteResearchDto,
    runId: string,
    items: readonly EvidenceItem[],
    directKeys: ReadonlySet<string>,
    validation?: EvidenceValidation,
  ): void {
    this.evidenceStore.persistInBackground({
      runId,
      userId,
      threadId: dto.threadId ?? null,
      round: dto.round ?? 1,
      workflow: dto.workflow,
      items,
      directKeys,
      now: new Date(),
      ...(validation === undefined ? {} : { validation }),
    });
  }

  /** The bounded model comparison first, then code's validation of the bundle. */
  private async checkEvidence(
    userId: string,
    runId: string,
    dto: ExecuteResearchDto,
    state: ResearchRunState,
    bundle: EvidenceBundle,
    items: EvidenceItem[],
    trace: ResearchTraceEntry[],
  ): Promise<EvidenceBundle> {
    const queries = state.stats(items).queries;
    const pairs = await this.compareClaims(userId, runId, dto, state, bundle, queries, trace);
    return this.validate(bundle, queries, trace, pairs);
  }

  /**
   * The bounded model comparison (ADR-252), inside what is left of the run's time.
   * It never fails or delays the run past its deadline; without it validation is code only.
   */
  private async compareClaims(
    userId: string,
    runId: string,
    dto: ExecuteResearchDto,
    state: ResearchRunState,
    bundle: EvidenceBundle,
    queries: readonly string[],
    trace: ResearchTraceEntry[],
  ): Promise<ModelClaimPair[]> {
    if (this.claimModel === undefined) {
      return [];
    }
    const start = Date.now();
    const result = await this.claimModel.compare({
      userId,
      runId,
      depth: dto.depth ?? null,
      bundle,
      queries,
      deadlineAt: state.workDeadlineAt,
    });
    if (result.spend.calls > 0) {
      const status = result.outcome === ClaimModelOutcome.COMPARED ? 'ok' : 'warning';
      const summary = `${result.outcome} calls=${String(result.spend.calls)} matches=${String(result.pairs.length)}`;
      trace.push(traceEntry('claim_model', status, Date.now() - start, summary));
    }
    return result.pairs;
  }

  /** B5 validation of a finished bundle. Never fails the run: on an error the bundle goes out unvalidated. */
  private validate(
    bundle: EvidenceBundle,
    queries: readonly string[],
    trace: ResearchTraceEntry[],
    modelPairs: readonly ModelClaimPair[] = [],
  ): EvidenceBundle {
    const start = Date.now();
    try {
      const validated = withValidation(bundle, queries, modelPairs);
      const { validation } = validated;
      if (validation !== undefined) {
        const summary =
          `sources=${String(validation.sources.length)} independent=${String(validation.independentSources)} ` +
          `claims=${String(validation.claims.length)} disagreements=${String(validation.disagreements.length)}`;
        trace.push(traceEntry('validate', 'ok', Date.now() - start, summary));
        this.logger.log(`research.validate: ${summary} ms=${String(Date.now() - start)}`);
      }
      return validated;
    } catch (error) {
      const message = describeFetchFailure(error);
      this.logger.warn(`research.validate_failed: ${describeErrorForLog(error)}`);
      trace.push(traceEntry('validate', 'warning', Date.now() - start, message));
      return bundle;
    }
  }

  /** One search call. A total failure comes back as a value (see `searchFailed`); any other error throws. */
  private async searchOnce(
    userId: string,
    dto: ExecuteResearchDto,
    query: string,
  ): Promise<SearchExecutionResult | BusinessException> {
    try {
      return await this.searchService.execute(userId, {
        providerId: dto.searchProviderId,
        query,
        maxResults: dto.maxResults,
        filters: {
          ...(dto.filters ?? {}),
          researchWorkflow: dto.workflow,
          researchMode: dto.mode,
        },
      });
    } catch (error) {
      if (isTotalSearchFailure(error)) {
        return error;
      }
      throw error;
    }
  }

  /**
   * Every provider the search asked failed or timed out (each asked once). The run is not over: a page the user
   * linked, a thread's earlier sources or the other steps may still answer. The caller fails the run when they
   * did not. Any other error (a plan refusal, a bug) still ends it here.
   */
  private searchFailed(
    failure: BusinessException,
    state: ResearchRunState,
    trace: ResearchTraceEntry[],
    warnings: string[],
    start: number,
  ): {
    items: EvidenceItem[];
    providerSelection: EvidenceBundle['providerSelection'];
    failure: BusinessException;
  } {
    warnings.push(searchFailureWarning(failure));
    trace.push(traceEntry('search', 'warning', Date.now() - start, SEARCH_FAILED_TRACE_DETAIL));
    state.recordSearch({ queries: [], cachedSearches: 0, providersUsed: [], resultsFound: 0 });
    return {
      items: [],
      providerSelection: {
        providerId: null,
        providerName: null,
        providerKind: null,
        selectionMode: ProviderSelectionMode.NONE,
        fallbackUsed: false,
        attemptedProviders: [],
      },
      failure,
    };
  }

  private needsFetch(workflow: ResearchWorkflowKind): boolean {
    return (
      workflow === ResearchWorkflowKind.SEARCH_THEN_FETCH ||
      workflow === ResearchWorkflowKind.SEARCH_FETCH_EXTRACT
    );
  }

  private needsExtract(workflow: ResearchWorkflowKind): boolean {
    return workflow === ResearchWorkflowKind.SEARCH_FETCH_EXTRACT;
  }

  private async runSearch(
    userId: string,
    dto: ExecuteResearchDto,
    state: ResearchRunState,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
  ): Promise<{
    items: EvidenceItem[];
    providerSelection: EvidenceBundle['providerSelection'];
    failure?: BusinessException;
  }> {
    if (state.engine) {
      return this.multiQuerySearch.run(userId, dto, state, trace, toolsUsed, warnings);
    }
    const start = Date.now();
    // The provider takes a QUERY; the user wrote a prompt. Sending the prompt
    // verbatim used to 400 the whole run past 500 characters, which silently
    // disabled research for anyone who wrote a long message. URLs were already
    // detected from the FULL intent above, so nothing is lost by clamping here.
    // A planner-written query wins over the raw prompt when one was supplied.
    const clamped = clampSearchQuery(dto.searchQuery ?? dto.intent);
    if (clamped.truncated) {
      warnings.push(
        `The search query was shortened to ${String(clamped.query.length)} characters; ` +
          `your full message was still used for everything else.`,
      );
    }
    const searchResult = await this.searchOnce(userId, dto, clamped.query);
    if (searchResult instanceof BusinessException) {
      return this.searchFailed(searchResult, state, trace, warnings, start);
    }
    warnings.push(...(searchResult.warnings ?? []));
    toolsUsed.push('web_search', `search:${String(searchResult.providerKind).toLowerCase()}`);
    const searchStatus =
      (searchResult.warnings?.length ?? 0) > 0 || searchResult.results.length === 0
        ? 'warning'
        : 'ok';
    const warningSummary =
      (searchResult.warnings?.length ?? 0) > 0
        ? ` warnings=${searchResult.warnings?.join(' | ')}`
        : '';
    trace.push(
      traceEntry(
        'search',
        searchStatus,
        Date.now() - start,
        `${String(searchResult.results.length)} results from ${searchResult.providerName} (${searchResult.selectionMode}${searchResult.fallbackUsed ? ', fallback' : ''})${warningSummary}`,
      ),
    );
    // Counters for the `research.run:` log line only; no bundle field on this path.
    state.recordSearch({
      queries: [clamped.query],
      cachedSearches: 0,
      providersUsed: searchResult.attemptedProviders,
      resultsFound: searchResult.results.length,
    });
    state.recordGoogle(googleCountsOf([searchResult], []));
    state.recordProviderText(searchResult.results);
    return {
      items: searchResult.results.map((result) => searchResultToEvidence(result)),
      providerSelection: {
        providerId: searchResult.providerId,
        providerName: searchResult.providerName,
        providerKind: searchResult.providerKind,
        selectionMode: searchResult.selectionMode,
        fallbackUsed: searchResult.fallbackUsed,
        attemptedProviders: searchResult.attemptedProviders,
      },
    };
  }

  /**
   * Opens the URLs the user wrote, before any search runs.
   *
   * Two rules make this honest rather than merely useful:
   *
   * - **It only runs in a workflow that already fetches.** A `SEARCH_ONLY` run
   *   was priced and chosen as a run that does not open pages; quietly opening
   *   one because a link appeared would change what the user paid for. The run
   *   instead records a warning naming the URL it did not open, so the answer
   *   can say so rather than pretending.
   * - **Every failure becomes a warning, never silence.** A run that fails
   *   cleanly used to produce zero items AND zero warnings, and downstream the
   *   model is only told that browsing happened when one of those is non-empty.
   *   So the moment fetching broke was exactly the moment the model was told
   *   nothing and answered "I can't browse the web" from its training prior.
   *
   * The fetch itself goes through `FetchService`, which owns the SSRF guard,
   * the domain policy and the cache. This adds a caller, not a second path.
   */
  private async runDirectFetch(
    userId: string,
    urls: string[],
    dto: ExecuteResearchDto,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    phase: FetchPhaseState,
    tunables: ResearchTunables,
  ): Promise<{ items: EvidenceItem[]; rawByUrl: Map<string, string> }> {
    const rawByUrl = new Map<string, string>();
    if (urls.length === 0) {
      return { items: [], rawByUrl };
    }

    if (!this.needsFetch(dto.workflow)) {
      const listed = urls.join(', ');
      warnings.push(
        `The request contained ${String(urls.length)} link(s) (${listed}) that were NOT opened: ` +
          `this run is search-only. Choose a mode that fetches pages to read them.`,
      );
      trace.push(traceEntry('fetch.direct', 'skipped', null, `search-only workflow: ${listed}`));
      return { items: [], rawByUrl };
    }

    const items: EvidenceItem[] = [];
    const outcomes = await runFetchBatch(urls, {
      urlOf: (url) => url,
      worker: (url) =>
        this.fetchService.fetchPage(
          userId,
          { url, render: dto.render },
          purposeOfRequestedUrl(url, dto.userLinkUrls),
        ),
      concurrency: tunables.fetchConcurrency,
      deadlineMs: tunables.fetchPhaseDeadlineMs,
    });
    phase.record(outcomes, 'user');
    this.logBatch('user', outcomes);
    for (const outcome of outcomes) {
      const took = this.tookMs(outcome);
      if (outcome.status !== 'OK' || outcome.value === undefined) {
        // Named explicitly, because this is the one the user will ask about:
        // they pasted THIS link and it is THIS page that could not be read.
        const reason = outcome.error ?? outcome.status;
        warnings.push(`Could not open the link you provided (${outcome.url}): ${reason}`);
        trace.push(
          traceEntry(
            'fetch.direct',
            'warning',
            took,
            `${outcome.url}: [${outcome.status}] ${reason}`,
          ),
        );
        continue;
      }
      const result = outcome.value;
      pushFetchToolMarker(toolsUsed, result);
      toolsUsed.push('web_fetch:user_url');
      const evidence = { ...this.directFetchResultToEvidence(result), fetchStatus: 'OK' as const };
      if (result.thinContent === true) {
        warnings.push(
          `The link you provided (${outcome.url}) returned only a page shell even after rendering; its content was not readable and may require sign-in.`,
        );
      }
      items.push(evidence);
      if (result.rawHtml !== undefined) {
        rawByUrl.set(evidence.url, result.rawHtml);
      }
      trace.push(
        traceEntry(
          'fetch.direct',
          'ok',
          took,
          `${outcome.url} (${String(result.byteSize)} bytes${result.cacheHit ? ', cached' : ''})`,
        ),
      );
    }
    return { items, rawByUrl };
  }

  /**
   * Opens the best search hits in parallel (ADR-211): distinct hosts first, a
   * bounded pool across hosts, one host serial, one wall-clock cap for the
   * whole phase. Results are reported in search-rank order, not completion order.
   */
  private async runFetch(
    userId: string,
    searchItems: EvidenceItem[],
    state: ResearchRunState,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    phase: FetchPhaseState,
    pageBudgetMs: number,
  ): Promise<FrontierInput['searched']> {
    // The frontier (B6, depth 3+) reads its share of the SAME page budget afterwards.
    const targets = selectFetchTargets(
      searchItems,
      state.fetchTopN - frontierShareOf(state.engine, state.depth, state.fetchTopN),
      state.tunables.fetchMaxPerHost,
    );
    // Thread memory (a): a target this thread read in the last 24 h is served
    // from the stored excerpt, so it is not fetched (and not billed) again.
    const reused = new Map<EvidenceItem, EvidenceItem>();
    for (const target of targets) {
      const page = state.reusedPageFor(target);
      if (page !== null) {
        reused.set(target, page);
        trace.push(traceEntry('fetch.reused', 'ok', 0, `${target.url}: from thread memory`));
      }
    }
    // A long page text that Exa or Firecrawl already returned with the hit counts as the page read: nothing is
    // fetched or billed for it. Only when it is real text (not a shell), and the URL is one we would open.
    const provided = await this.pagesFromProviderText(
      targets.filter((target) => !reused.has(target)),
      state,
      trace,
    );
    const live = targets.filter((target) => !reused.has(target) && !provided.has(target));
    const fetchedByTarget = new Map<EvidenceItem, EvidenceItem>();
    const rawByUrl = new Map<string, string>();
    const links: PageLinks[] = [];
    const hasFrontier = frontierShareOf(state.engine, state.depth, state.fetchTopN) > 0;
    const outcomes = await runFetchBatch(live, {
      urlOf: (item) => item.url,
      worker: (item) => this.fetchService.fetchPage(userId, { url: item.url }),
      concurrency: state.tunables.fetchConcurrency,
      deadlineMs: firstWaveBudgetMs(pageBudgetMs, hasFrontier, state.tunables.fetchPhaseDeadlineMs),
    });
    phase.record(outcomes, 'search');
    this.logBatch('search', outcomes);
    for (const outcome of outcomes) {
      const item = live[outcome.index];
      const evidence =
        item === undefined
          ? null
          : this.acceptFetched(item, outcome, trace, toolsUsed, warnings, rawByUrl);
      if (item !== undefined && evidence !== null) {
        fetchedByTarget.set(item, evidence);
        links.push({ from: evidence.url, links: outcome.value?.links ?? [] });
      }
    }
    // Rank order of the targets, whichever way each page was obtained.
    const items = targets.flatMap((target) => {
      const page = reused.get(target) ?? provided.get(target) ?? fetchedByTarget.get(target);
      return page === undefined ? [] : [page];
    });
    return { items, rawByUrl, targets, links };
  }

  /**
   * Targets whose page text a search provider already returned (`research.useProviderContent`): the hit becomes a
   * page read without a fetch. A short, empty or shell text is not used (the page is opened normally), and neither
   * is a URL whose domain policy or robots.txt would refuse the fetch.
   */
  private async pagesFromProviderText(
    targets: readonly EvidenceItem[],
    state: ResearchRunState,
    trace: ResearchTraceEntry[],
  ): Promise<Map<EvidenceItem, EvidenceItem>> {
    const provided = new Map<EvidenceItem, EvidenceItem>();
    if (!state.tunables.useProviderContent) {
      return provided;
    }
    const candidates = targets.flatMap((target) => {
      const text = state.providerTextOf(target.url);
      return text !== null && isUsableProviderText(text, state.tunables.providerContentMinChars)
        ? [{ target, text }]
        : [];
    });
    const checked = await Promise.all(
      candidates.map(async ({ target, text }) => ({
        target,
        text,
        allowed: await this.fetchService.mayUseProviderText(target.url),
      })),
    );
    for (const { target, text, allowed } of checked) {
      if (allowed) {
        provided.set(target, pageFromProviderText(target, text));
        trace.push(
          traceEntry(
            'fetch.provider',
            'ok',
            0,
            `${target.url}: page text from the search provider`,
          ),
        );
      }
    }
    return provided;
  }

  /**
   * The two page waves: the pasted links and the best hits side by side, then the
   * cross-site frontier (B6) with its share of the same page budget.
   */
  private async fetchPageWaves(
    userId: string,
    dto: ExecuteResearchDto,
    input: PageWaveInput,
    state: ResearchRunState,
    run: FrontierRunLog,
  ): Promise<PageWaveResult> {
    const { trace, toolsUsed, warnings, phase } = run;
    const now = Date.now();
    const extracts = this.needsExtract(dto.workflow);
    const pageBudgetMs = pagePhaseBudgetMs(
      state.workDeadlineAt,
      extracts,
      now,
      state.tunables.fetchPhaseDeadlineMs,
    );
    const deadlineAt = now + pageBudgetMs;
    const targets = [...input.searchTargets];
    const [direct, searched] = await Promise.all([
      input.directPromise,
      this.runFetch(userId, targets, state, trace, toolsUsed, warnings, phase, pageBudgetMs),
    ]);
    const fetch = await this.runFrontier(
      userId,
      {
        searched,
        direct: direct.items,
        searchTargets: input.searchTargets,
        seen: [...input.requestedUrls, ...(dto.excludeUrls ?? [])],
      },
      [dto.intent, ...state.stats([]).queries].join(' '),
      state,
      { ...run, deadlineAt },
    );
    return { direct, fetch, deadlineAt };
  }

  /**
   * Second wave (B6): unread hits and on-topic links to other sites compete for
   * the frontier's share of the page budget. Same fetch path, same bounds; the
   * content-hash dedupe that follows drops a copy of a page already read.
   */
  private async runFrontier(
    userId: string,
    first: FrontierInput,
    topic: string,
    state: ResearchRunState,
    run: FrontierRunLog,
  ): Promise<{ items: EvidenceItem[]; rawByUrl: Map<string, string> }> {
    const { searched } = first;
    const limit = frontierShareOf(state.engine, state.depth, state.fetchTopN);
    const remainingMs = (run.deadlineAt ?? 0) - Date.now();
    if (limit === 0 || remainingMs < PAGE_PHASE_MIN_BUDGET_MS) {
      return searched;
    }
    const picked = pickFrontier({
      hits: first.searchTargets.filter((item) => !searched.targets.includes(item)),
      pageLinks: searched.links,
      topic: topicTokensOf(topic),
      seenUrls: [
        ...first.seen,
        ...[...searched.targets, ...searched.items, ...first.direct].map((item) => item.url),
      ],
      limit,
    }).filter((candidate) => !state.excludes(candidate.url));
    const outcomes = await runFetchBatch(picked, {
      urlOf: (candidate) => candidate.url,
      worker: (candidate) => this.fetchService.fetchPage(userId, { url: candidate.url }),
      concurrency: state.tunables.fetchConcurrency,
      deadlineMs: remainingMs,
    });
    run.phase.record(outcomes, 'search');
    this.logBatch('frontier', outcomes);
    const rawByUrl = new Map(searched.rawByUrl);
    const items = outcomes.flatMap((outcome): EvidenceItem[] => {
      const candidate = picked[outcome.index];
      if (candidate === undefined) {
        return [];
      }
      const hit = candidate.hit ?? frontierHitOf(candidate);
      // chat prints warnings outside the untrusted fence, and a PAGE wrote a followed link's
      // address: its failure goes to the trace only. An unread search hit warns as before.
      const warnings = candidate.hit === null ? [] : run.warnings;
      const page = this.acceptFetched(hit, outcome, run.trace, run.toolsUsed, warnings, rawByUrl);
      if (page === null) {
        return [];
      }
      return [
        candidate.parentUrl === null ? page : { ...page, discoveredFrom: candidate.parentUrl },
      ];
    });
    run.trace.push(
      traceEntry(
        'frontier',
        'ok',
        null,
        `${String(items.length)}/${String(picked.length)} pages read, ${String(picked.filter((c) => c.hit === null).length)} reached by links`,
      ),
    );
    return { items: [...searched.items, ...items], rawByUrl };
  }

  /** After the pages are read: extraction (when asked), then the pages' own captions. */
  private async enrichPages(
    userId: string,
    runId: string,
    { pages, rawByUrl }: { pages: EvidenceItem[]; rawByUrl: ReadonlyMap<string, string> },
    dto: ExecuteResearchDto,
    state: ResearchRunState,
    run: FrontierRunLog,
  ): Promise<void> {
    if (this.needsExtract(dto.workflow)) {
      await this.runExtract(
        userId,
        runId,
        pages,
        new Map(rawByUrl),
        dto,
        run.trace,
        run.toolsUsed,
        run.warnings,
        extractionDeadlineAt(state.workDeadlineAt, Date.now()),
      );
    }
    await this.readCaptions(userId, pages, rawByUrl, dto, state, run);
  }

  /** Captions of the read pages' own videos (B6), engine runs from depth 2. */
  private async readCaptions(
    userId: string,
    pages: EvidenceItem[],
    rawByUrl: ReadonlyMap<string, string>,
    dto: ExecuteResearchDto,
    state: ResearchRunState,
    run: FrontierRunLog,
  ): Promise<void> {
    const remainingMs = (run.deadlineAt ?? 0) - Date.now();
    const deep = state.engine && state.depth !== null && state.depth >= CAPTION_MIN_DEPTH;
    if (!deep || remainingMs < PAGE_PHASE_MIN_BUDGET_MS) {
      return;
    }
    const { trace, toolsUsed } = run;
    await attachCaptions({
      deadlineMs: remainingMs,
      pages,
      rawByUrl,
      languages: dto.languages ?? [],
      fetchTrack: async (url) => {
        const result = await this.fetchService.fetchPage(
          userId,
          { url, timeoutMs: CAPTION_FETCH_TIMEOUT_MS },
          FetchPurpose.MACHINE_READABLE,
        );
        return { content: result.rawHtml ?? result.content, finalUrl: result.finalUrl };
      },
      toolsUsed,
      trace,
    });
  }

  /** One search-hit fetch outcome: the page as evidence, or a warning and null. */
  private acceptFetched(
    item: EvidenceItem,
    outcome: FetchBatchOutcome<FetchResult>,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    rawByUrl: Map<string, string>,
  ): EvidenceItem | null {
    item.fetchStatus = outcome.status;
    const took = this.tookMs(outcome);
    if (outcome.status !== 'OK' || outcome.value === undefined) {
      const reason = outcome.error ?? outcome.status;
      warnings.push(`Fetch failed for ${item.url}: ${reason}`);
      trace.push(
        traceEntry('fetch', 'warning', took, `${item.url}: [${outcome.status}] ${reason}`),
      );
      return null;
    }
    const result = outcome.value;
    pushFetchToolMarker(toolsUsed, result);
    const evidence = { ...this.fetchResultToEvidence(item, result), fetchStatus: 'OK' as const };
    if (result.rawHtml !== undefined) {
      rawByUrl.set(evidence.url, result.rawHtml);
    }
    trace.push(
      traceEntry(
        'fetch',
        'ok',
        took,
        `${item.url} (${String(result.byteSize)} bytes${result.cacheHit ? ', cached' : ''})`,
      ),
    );
    return evidence;
  }

  /**
   * Same page reached by two routes (a redirect, a mirror, tracking params):
   * keep the first by rank. Direct pages win over search pages. In an engine
   * run the body key is the normalised sha256 (`contentHash`, stamped on every
   * page), so a syndicated copy that differs only in case or spacing is
   * dropped too; each drop is counted in `stats.duplicatesRemoved`.
   */
  private dropDuplicatePages(
    direct: EvidenceItem[],
    fetched: EvidenceItem[],
    trace: ResearchTraceEntry[],
    state: ResearchRunState,
  ): EvidenceItem[] {
    const seenUrl = new Set(direct.map((item) => canonicalUrlKey(item.url)));
    const seenBody = new Set(direct.map((item) => state.bodyKeyOf(item)));
    const kept: EvidenceItem[] = [];
    for (const item of fetched) {
      const urlKey = canonicalUrlKey(item.url);
      const bodyKey = state.bodyKeyOf(item);
      if (seenUrl.has(urlKey) || (item.snippet.length > 0 && seenBody.has(bodyKey))) {
        trace.push(traceEntry('fetch.dedupe', 'skipped', null, `${item.url}: duplicate page`));
        state.duplicatesRemoved += 1;
        continue;
      }
      seenUrl.add(urlKey);
      seenBody.add(bodyKey);
      kept.push(item);
    }
    return kept;
  }

  private tookMs(outcome: { startedAt: number | null; endedAt: number | null }): number | null {
    return outcome.startedAt !== null && outcome.endedAt !== null
      ? outcome.endedAt - outcome.startedAt
      : null;
  }

  /** Per-page start/end offsets so overlap is visible in the logs; hosts only, never a full URL. */
  private logBatch(
    origin: string,
    outcomes: ReadonlyArray<{
      url: string;
      status: string;
      startedAt: number | null;
      endedAt: number | null;
    }>,
  ): void {
    const starts = outcomes.flatMap((o) => (o.startedAt === null ? [] : [o.startedAt]));
    const t0 = starts.length > 0 ? Math.min(...starts) : 0;
    const rows = outcomes.map((o) => {
      const start = o.startedAt === null ? '-' : String(o.startedAt - t0);
      const end = o.endedAt === null ? '-' : String(o.endedAt - t0);
      return `${hostLaneKey(o.url)}[${o.status} ${start}..${end}ms]`;
    });
    this.logger.log(`research.fetch.batch origin=${origin} pages=${rows.join(' ')}`);
  }

  private async runExtract(
    userId: string,
    runId: string,
    fetchItems: EvidenceItem[],
    rawByUrl: Map<string, string>,
    dto: ExecuteResearchDto,
    trace: ResearchTraceEntry[],
    toolsUsed: string[],
    warnings: string[],
    deadlineAt: number,
  ): Promise<void> {
    const profile = dto.extractionProfile ?? ExtractionProfile.ARTICLE;
    if (fetchItems.length === 0) {
      trace.push(traceEntry('extract', 'skipped', 0, 'No fetched items available'));
      warnings.push('Extract skipped because there were no fetched evidence items.');
      return;
    }

    const profileTool = `scrape:${profile.toLowerCase()}`;
    let extractedCount = 0;
    let skippedCount = 0;
    let attemptedCount = 0;

    for (const item of fetchItems) {
      const start = Date.now();
      const rawHtml = rawByUrl.get(item.url) ?? item.snippet;
      if (rawHtml.length === 0) {
        skippedCount += 1;
        trace.push(traceEntry(profileTool, 'skipped', 0, `${item.url}: empty html/content`));
        continue;
      }
      attemptedCount += 1;
      // One `WEB_EXTRACT` unit held before the work: consumed only when the page gave text, else given back.
      const requestId = `${runId}:extract:${String(attemptedCount)}:${sha1Short(item.url)}`;
      const hold = await this.holdExtractionBy(userId, requestId, deadlineAt);
      if (!hold.allowed) {
        warnings.push(`Extraction stopped: ${hold.reason} Pages keep the text that was read.`);
        trace.push(traceEntry(profileTool, 'warning', Date.now() - start, hold.reason));
        break;
      }
      // Named only once extraction really runs: a refused run never claims it (rule 41).
      pushOnce(toolsUsed, 'web_extract', profileTool);
      let outcome: FeatureSettlementOutcome = 'RELEASE';
      try {
        const out = this.scrapeService.extract(rawHtml, item.url, profile);
        item.source = 'scrape';
        item.structured = out.structured;
        if (out.title !== null && (item.title === null || item.title.length === 0)) {
          item.title = out.title;
        }
        if (out.text.length > 0) {
          item.snippet = out.text;
        }
        extractedCount += 1;
        outcome = out.text.length > 0 ? 'CONSUME' : 'RELEASE';
        warnings.push(...out.warnings.map((warning) => `scrape(${item.url}): ${warning}`));
        trace.push(
          traceEntry(
            profileTool,
            'ok',
            Date.now() - start,
            `${item.url} -> ${String(out.text.length)} chars`,
          ),
        );
      } catch (error) {
        const message = describeFetchFailure(error);
        skippedCount += 1;
        warnings.push(`Scrape failed for ${item.url}: ${message}`);
        trace.push(traceEntry(profileTool, 'warning', Date.now() - start, message));
      } finally {
        await this.settleExtraction(userId, hold.reservationId, outcome);
      }
    }

    const status = extractedCount > 0 ? 'ok' : 'warning';
    trace.push(
      traceEntry(
        'extract',
        status,
        null,
        `extracted=${String(extractedCount)} skipped=${String(skippedCount)} profile=${profile}`,
      ),
    );
  }

  /** The plan's hold is settled, and a delivered extraction goes to the cost ledger. */
  private async settleExtraction(
    userId: string,
    reservationId: string | null,
    outcome: FeatureSettlementOutcome,
  ): Promise<void> {
    await this.researchUsage.settle(reservationId, outcome);
    this.spend?.record(userId, ResearchSpendKind.EXTRACT, outcome === 'CONSUME' ? 1 : 0);
  }

  /**
   * The hold, refused once extraction's time is up: what is already extracted is delivered rather
   * than lost with the whole run. A hold granted after the wait ended is given straight back.
   */
  private async holdExtractionBy(
    userId: string,
    requestId: string,
    deadlineAt: number,
  ): Promise<ExtractionHold> {
    const timeUp: ExtractionHold = { allowed: false, reason: EXTRACTION_TIME_UP_REASON };
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      return timeUp;
    }
    const pending = this.holdExtraction(userId, requestId);
    const waited = await waitAtMost(pending, remainingMs);
    if (waited.done) {
      return waited.value;
    }
    void pending.then(async (late) => {
      if (late.allowed) {
        await this.researchUsage.settle(late.reservationId, 'RELEASE');
      }
    });
    return timeUp;
  }

  /** Never fails the run: a plan refusal (or an unreadable answer) stops extraction and is said in the warnings. */
  private async holdExtraction(userId: string, requestId: string): Promise<ExtractionHold> {
    try {
      const reservationId = await this.researchUsage.reserve(userId, 'WEB_EXTRACT', requestId);
      return { allowed: true, reservationId };
    } catch (error) {
      return { allowed: false, reason: describeFetchFailure(error) };
    }
  }

  private finalize(
    dto: ExecuteResearchDto,
    providerSelection: EvidenceBundle['providerSelection'],
    items: EvidenceItem[],
    warnings: string[],
    toolsUsed: string[],
    maxItems: number | undefined = dto.maxPages,
  ): EvidenceBundle {
    return buildEvidenceBundle({
      intent: dto.intent,
      workflow: dto.workflow,
      requestedModel: dto.requestedModel ?? null,
      requestedProvider: dto.requestedProvider ?? null,
      providerSelection,
      helperModels: [],
      toolsUsed: [...new Set(toolsUsed)],
      items,
      warnings,
      mode: dto.mode,
      maxItems,
    });
  }

  private async completeRun(
    id: string,
    bundle: EvidenceBundle,
    trace: ResearchTraceEntry[],
  ): Promise<ResearchRun> {
    return this.runs.update(id, {
      status: ResearchRunStatus.COMPLETED,
      bundle: bundle as unknown as Prisma.InputJsonValue,
      trace: trace as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    });
  }

  private async failRun(
    id: string,
    trace: ResearchTraceEntry[],
    errorMessage: string,
  ): Promise<ResearchRun> {
    return this.runs.update(id, {
      status: ResearchRunStatus.FAILED,
      trace: trace as unknown as Prisma.InputJsonValue,
      errorMessage,
      completedAt: new Date(),
    });
  }

  /**
   * Evidence for a page the user named, which outranks anything discovered.
   *
   * `buildEvidenceBundle` sorts by confidence and then caps the list, so a
   * pasted link scoring like a search hit could be trimmed out of the very
   * bundle it was the point of. It gets the ceiling.
   */
  private directFetchResultToEvidence(result: FetchResult): EvidenceItem {
    return {
      id: sha1Short(`fetch:${result.finalUrl}`),
      title: result.title ?? null,
      url: result.finalUrl,
      snippet: result.content,
      source: 'fetch',
      providerKind: null,
      publishedAt: null,
      fetchedAt: new Date().toISOString(),
      confidence: DIRECT_FETCH_CONFIDENCE,
      ...fetchProvenanceOf(result),
    };
  }

  private fetchResultToEvidence(searchItem: EvidenceItem, result: FetchResult): EvidenceItem {
    return {
      id: sha1Short(`fetch:${result.finalUrl}`),
      title: result.title ?? searchItem.title,
      url: result.finalUrl,
      snippet: result.content,
      source: 'fetch',
      providerKind: null,
      publishedAt: searchItem.publishedAt,
      fetchedAt: new Date().toISOString(),
      confidence: Math.min(1, searchItem.confidence + 0.05),
      ...fetchProvenanceOf(result),
      ...(searchItem.query === undefined ? {} : { query: searchItem.query }),
      ...platformFieldsOf(searchItem),
    };
  }
}
