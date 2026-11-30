import { Injectable, Logger } from '@nestjs/common';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  SEARCH_CONTINUATION_NOTE_EMPTY,
  SEARCH_CONTINUATION_NOTE_FOUND,
  SEARCH_CONTINUATION_NOTE_OFF,
} from '../constants/search-continuation.constants';
import { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  SurfacePromisedSearchRequest,
  SurfacePromisedSearchRun,
} from '../types/surface-promised-search.types';
import { withContextSaveNote } from '../utilities/context-save-note.utility';
import { currentLabRun, isLabRunStopped } from '../utilities/lab-run.utility';
import { injectResearchEvidenceIntoContext } from '../utilities/research-prompt.utility';
import { ResearchEnricherManager } from './research-enricher.manager';
import { SearchContinuationManager } from './search-continuation.manager';

/**
 * Normal chat finishes a search a model only promised (ADR-227); Compare and Consensus do the same here, with their
 * own research path (rule 59). One round per answer: the promise is judged the same way, the search runs only when the
 * run was sent with research on and the plan has it, and the lane's model answers again with what was found, else
 * with an honest note. A second promise is kept as it is.
 */
@Injectable()
export class SurfacePromisedSearchManager {
  private readonly logger = new Logger(SurfacePromisedSearchManager.name);

  constructor(
    private readonly continuation: SearchContinuationManager,
    private readonly enricher: ResearchEnricherManager,
    private readonly accessControl: AccessControlService,
  ) {}

  async finish(request: SurfacePromisedSearchRequest): Promise<LlmResponse> {
    const { response, context, run, again } = request;
    if (isLabRunStopped(currentLabRun())) {
      return response;
    }
    const pending = await this.continuation.inspect(response, run.request);
    if (pending === null || isLabRunStopped(currentLabRun())) {
      return response;
    }
    const query = pending.query ?? run.request;
    const allowed = await this.webAllowed(run);
    const followUp = allowed
      ? await this.withEvidence(context, run, query)
      : withContextSaveNote(context, SEARCH_CONTINUATION_NOTE_OFF);
    const answer = await again(followUp);
    return { ...answer, promisedSearch: { query: pending.query, searched: allowed } };
  }

  private async webAllowed(run: SurfacePromisedSearchRun): Promise<boolean> {
    const mode = run.researchMode ?? ResearchMode.NONE;
    return (
      mode !== ResearchMode.NONE &&
      run.userToken.length > 0 &&
      (await this.accessControl.hasResearchAccess(run.userId))
    );
  }

  private async withEvidence(
    context: AssembledContext,
    run: SurfacePromisedSearchRun,
    query: string,
  ): Promise<AssembledContext> {
    const evidence = await this.searchOnce(run, query);
    return evidence.length === 0
      ? withContextSaveNote(context, SEARCH_CONTINUATION_NOTE_EMPTY)
      : withContextSaveNote(
          injectResearchEvidenceIntoContext(context, evidence),
          SEARCH_CONTINUATION_NOTE_FOUND,
        );
  }

  /** The evidence block for `query`, empty when nothing was found or the search failed. */
  private searchOnce(run: SurfacePromisedSearchRun, query: string): Promise<string> {
    const key = query.trim().toLowerCase();
    const running = run.searches.get(key);
    if (running !== undefined) {
      return running;
    }
    const search = this.search(run, query);
    run.searches.set(key, search);
    return search;
  }

  private async search(run: SurfacePromisedSearchRun, query: string): Promise<string> {
    try {
      const result = await this.enricher.enrich({
        mode: ResearchMode.SEARCH_FETCH,
        query,
        userAuthHeader: `Bearer ${run.userToken}`,
        threadId: run.threadId,
        ...(run.providerId === undefined ? {} : { providerId: run.providerId }),
      });
      return result.sources.length === 0 ? '' : result.evidence;
    } catch (error: unknown) {
      this.logger.warn(`search: failed - ${error instanceof Error ? error.message : 'unknown'}`);
      return '';
    }
  }
}
