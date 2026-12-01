import { Injectable, Logger } from '@nestjs/common';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  MODEL_RESEARCH_MAX_FOLLOW_UPS_PER_RUN,
  MODEL_RESEARCH_MAX_SEARCHES_PER_RUN,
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
    return {
      context:
        evidence.length === 0
          ? withContextSaveNote(plain, SEARCH_CONTINUATION_NOTE_EMPTY)
          : withContextSaveNote(
              injectResearchEvidenceIntoContext(plain, evidence),
              SEARCH_CONTINUATION_NOTE_FOUND,
            ),
      searched: true,
    };
  }

  private async webAllowed(run: SurfacePromisedSearchRun): Promise<boolean> {
    const mode = run.researchMode ?? ResearchMode.NONE;
    return (
      currentLocalOnlyTurn() === undefined &&
      mode !== ResearchMode.NONE &&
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
      budget.searches >= MODEL_RESEARCH_MAX_SEARCHES_PER_RUN ||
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
      ...sources.map(({ title, url, snippet }) => ({
        title,
        url,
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
