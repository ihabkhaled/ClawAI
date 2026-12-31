import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  MODEL_RESEARCH_MAX_FOLLOW_UPS_PER_RUN,
  MODEL_RESEARCH_NOTE_LIMIT,
  MODEL_RESEARCH_RUN_WINDOW_MS,
} from '../constants/model-research.constants';
import {
  SEARCH_CONTINUATION_NOTE_EMPTY,
  SEARCH_CONTINUATION_NOTE_FOUND,
  SEARCH_CONTINUATION_NOTE_OFF,
} from '../constants/search-continuation.constants';
import { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ResearchSource } from '../types/research-enricher.types';
import type { PendingSearch } from '../types/search-continuation.types';
import type {
  PromisedSearchFollowUp,
  SurfacePromisedSearchRequest,
  SurfacePromisedSearchRun,
} from '../types/surface-promised-search.types';
import { withContextSaveNote } from '../utilities/context-save-note.utility';
import { currentLabRun, isLabRunStopped } from '../utilities/lab-run.utility';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import { urlsOfEvidenceBlock } from '../utilities/media-link.utility';
import {
  vettedRequestQuery,
  withoutResearchAbility,
  withoutResearchRequest,
  withResearchAbility,
} from '../utilities/model-research-request.utility';
import {
  highestCitableSourceNumber,
  injectResearchEvidenceIntoContext,
} from '../utilities/research-prompt.utility';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { ResearchEnricherManager } from './research-enricher.manager';
import { SearchContinuationManager } from './search-continuation.manager';

/**
 * Normal chat finishes a search a model only promised (ADR-227); every other surface that answers the user does the
 * same here, with its own research path (rule 59): Compare, Consensus, Escalation and the labs. A model with web
 * sources may also ask for one more search (ADR-244). One round per answer, and one run (all its lanes and stages)
 * shares one evidence workspace with a bounded number of searches and extra model calls. The search runs only when the
 * run was sent with research on, the plan has it and the turn is not local-only; research-service holds the plan's
 * research allowance and the extra model call is metered at the chokepoint like any other.
 */
@Injectable()
export class SurfacePromisedSearchManager {
  private readonly logger = new Logger(SurfacePromisedSearchManager.name);

  constructor(
    private readonly continuation: SearchContinuationManager,
    private readonly enricher: ResearchEnricherManager,
    private readonly accessControl: AccessControlService,
    /** Videos among the found pages (ADR-271). Optional so a hand-built manager (specs) reads none. */
    @Optional() private readonly contextGateway?: ChatContextGatewayManager,
    /** The registry reader for `chat.modelResearchSearchesPerRun`; optional so a hand-built manager reads the default. */
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** The context of an answering call: a model may ask for more research only when this run may use the web. */
  async offer(
    context: AssembledContext,
    run: SurfacePromisedSearchRun | undefined,
  ): Promise<AssembledContext> {
    if (run === undefined) {
      return context;
    }
    const offered = withResearchAbility(context);
    return offered === context || !(await this.webAllowed(run)) ? context : offered;
  }

  async finish(request: SurfacePromisedSearchRequest): Promise<LlmResponse> {
    const { response, context, run, again } = request;
    if (isLabRunStopped(currentLabRun())) {
      return response;
    }
    const pending = await this.continuation.inspect(response, run.request);
    if (pending === null || isLabRunStopped(currentLabRun())) {
      return withoutResearchRequest(response, context);
    }
    if (run.budget.followUps >= MODEL_RESEARCH_MAX_FOLLOW_UPS_PER_RUN) {
      this.logger.warn(`finish: follow-up limit reached for thread ${run.threadId}`);
      return withoutResearchRequest(response, context);
    }
    // Taken before any await, so lanes running side by side cannot pass the limit together.
    run.budget.followUps += 1;
    const followUp = await this.followUp(request, pending);
    // A Stop pressed while the search ran: no further model is called.
    if (isLabRunStopped(currentLabRun())) {
      return withoutResearchRequest(response, context);
    }
    const answer = await again(followUp.context);
    return {
      ...withoutResearchRequest(answer, context),
      promisedSearch: { query: pending.query, searched: followUp.searched },
    };
  }

  private async followUp(
    { context: answered, run, response }: SurfacePromisedSearchRequest,
    pending: PendingSearch,
  ): Promise<PromisedSearchFollowUp> {
    const plain = withoutResearchAbility(answered);
    const refused = (note: string): PromisedSearchFollowUp => ({
      context: withContextSaveNote(plain, note),
      searched: false,
    });
    if (!(await this.webAllowed(run))) {
      return refused(SEARCH_CONTINUATION_NOTE_OFF);
    }
    const query = vettedRequestQuery(pending.query, run.request, answered, response);
    const search = query === null ? null : this.searchOnce(run, query, answered);
    if (search === null) {
      this.logger.warn(`followUp: research request not searched for thread ${run.threadId}`);
      return refused(MODEL_RESEARCH_NOTE_LIMIT);
    }
    const evidence = await search;
    if (evidence.length === 0) {
      return {
        context: withContextSaveNote(plain, SEARCH_CONTINUATION_NOTE_EMPTY),
        searched: true,
      };
    }
    const found = withContextSaveNote(
      injectResearchEvidenceIntoContext(plain, evidence),
      SEARCH_CONTINUATION_NOTE_FOUND,
    );
    return { context: await this.withFoundVideos(found, run, evidence), searched: true };
  }

  private async withFoundVideos(
    context: AssembledContext,
    run: SurfacePromisedSearchRun,
    evidence: string,
  ): Promise<AssembledContext> {
    if (this.contextGateway === undefined) {
      return context;
    }
    return this.contextGateway.withSearchLinks({
      context,
      userId: run.userId,
      threadId: run.threadId,
      question: run.request,
      urls: urlsOfEvidenceBlock(evidence),
      settings: undefined,
    });
  }

  private async webAllowed(run: SurfacePromisedSearchRun): Promise<boolean> {
    const mode = run.researchMode ?? ResearchMode.NONE;
    return (
      currentLocalOnlyTurn() === undefined &&
      mode !== ResearchMode.NONE &&
      // The run of a Deep research job's sources has no bearer of its own: the sources are the whole research.
      mode !== ResearchMode.DEEP_RESEARCH &&
      run.userToken.length > 0 &&
      (await this.accessControl.hasResearchAccess(run.userId))
    );
  }

  /**
   * The evidence block for `query` from the run's shared workspace: empty when nothing was found or the search failed.
   * Null when a new search is past the run's limit or window.
   */
  private searchOnce(
    run: SurfacePromisedSearchRun,
    query: string,
    answered: AssembledContext,
  ): Promise<string> | null {
    const key = query.trim().toLowerCase();
    const running = run.searches.get(key);
    if (running !== undefined) {
      return running;
    }
    const { budget } = run;
    const now = Date.now();
    if (
      budget.searches >=
        readChatSetting(this.settings, chatSettingsRegistry.settings.modelResearchSearchesPerRun) ||
      now - (budget.firstSearchAtMs ?? now) > MODEL_RESEARCH_RUN_WINDOW_MS
    ) {
      return null;
    }
    budget.searches += 1;
    budget.firstSearchAtMs ??= now;
    const search = this.search(run, query, answered);
    run.searches.set(key, search);
    return search;
  }

  /**
   * The new sources are numbered after every source the model already has, and join the run's source list in that
   * order. Numbered from 1 again, a [1] in the answer named two pages and the list never showed the new ones.
   */
  private numberAfter(
    run: SurfacePromisedSearchRun,
    answered: AssembledContext,
    sources: readonly ResearchSource[],
  ): number {
    const listed = run.transcript?.sources;
    const first =
      Math.max(
        highestCitableSourceNumber(answered),
        run.lastSourceNumber ?? 0,
        listed?.length ?? 0,
      ) + 1;
    run.lastSourceNumber = first + sources.length - 1;
    listed?.push(
      ...sources.map(({ title, url, snippet }, position) => ({
        title,
        url,
        number: first + position,
        ...(snippet === undefined ? {} : { snippet }),
      })),
    );
    return first;
  }

  private async search(
    run: SurfacePromisedSearchRun,
    query: string,
    answered: AssembledContext,
  ): Promise<string> {
    try {
      const result = await this.enricher.enrich({
        mode: ResearchMode.SEARCH_FETCH,
        query,
        userAuthHeader: `Bearer ${run.userToken}`,
        threadId: run.threadId,
        numberSources: (sources) => this.numberAfter(run, answered, sources),
        ...(run.providerId === undefined ? {} : { providerId: run.providerId }),
      });
      return result.sources.length === 0 ? '' : result.evidence;
    } catch (error: unknown) {
      this.logger.warn(`search: failed - ${error instanceof Error ? error.message : 'unknown'}`);
      return '';
    }
  }
}
