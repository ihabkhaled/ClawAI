import { HttpStatus, type Logger } from '@nestjs/common';
import { BillingErrorCode } from '@claw/shared-types';
import { BusinessException } from '../../../common/errors';
import { LOCAL_ONLY_ROUTING_MODES } from '../../../common/constants';
import type { MessageRoutedData, ThreadSettings } from '../types/execution.types';
import type { PreparedExecution } from '../types/execution-outcome.types';
import type { AssembledContext } from '../types/context.types';
import { type AttachmentDeliveryManager } from './attachment-delivery.manager';
import { type SearchFirstManager } from './search-first.manager';
import { WORKFLOW_KIND_SEARCH_FIRST } from '../constants/search-first.constants';
import type { SearchFirstOutcome } from '../types/search-first.types';
import { type ChatStreamService } from '../services/chat-stream.service';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import {
  hasVideoAttachment,
  resolveVideoAttachmentCandidates,
} from '../utilities/video-attachment-routing.utility';
import { type AccessControlService } from '../services/access-control.service';
import { HARD_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import { pickedModelCandidateChain } from '../utilities/picked-model-fallback.utility';
import { PLAN_ROUTING_REFUSED_MESSAGE } from '../constants/plan-feature-refusal.constants';
import { assertNotPrivacyRefused } from '../utilities/privacy-first-refusal.utility';
import {
  buildExecutionContext,
  extractUserPrompt,
  hasGroundingMaterial,
  resolveExecutionOptions,
} from '../utilities/execution-options.utility';
import { searchFirstQuery, withToolHonestyNote } from '../utilities/turn-web-search.utility';
import type { SearchedVideosAdder } from '../types/chat-execution-collaborators.types';

/**
 * Everything a turn settles before the first provider is dialled: the candidate chain,
 * the options and quota ceiling, and the search-first enrichment.
 */
export class ExecutionPreparationManager {
  constructor(
    private readonly logger: Logger,
    private readonly chatStreamService: ChatStreamService,
    private readonly accessControlService: AccessControlService,
    private readonly searchFirstManager: SearchFirstManager,
    private readonly attachmentDelivery: AttachmentDeliveryManager | undefined,
    private readonly withSearchedVideos: SearchedVideosAdder,
  ) {}

  // Everything `execute` settles before the first provider is dialled: the
  // candidate chain, the options, the context the models will see, and the
  // optional search-first enrichment.
  async prepareExecution(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    crawlRetrieval: CrawlRetrievalContext | undefined,
  ): Promise<PreparedExecution> {
    this.logger.log(
      `execute: starting for message ${payload.messageId} with provider=${payload.selectedProvider} model=${payload.selectedModel}`,
    );
    assertNotPrivacyRefused(payload.routingRefusalCode);
    if (payload.selectedProvider === 'UNAVAILABLE') {
      // The plan refused and nothing is down: do not tell the user to enable a connector.
      if (payload.routingRefusalCode === BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN) {
        throw new BusinessException(
          PLAN_ROUTING_REFUSED_MESSAGE,
          BillingErrorCode.MODEL_NOT_ALLOWED_FOR_PLAN,
          HttpStatus.FORBIDDEN,
        );
      }
      throw new BusinessException(
        'No reachable AI text model is available. Enable a cloud connector or start a local model runtime, then retry.',
        'NO_REACHABLE_EXECUTION_MODEL',
      );
    }
    if (payload.routingMode === 'AUTO') {
      this.chatStreamService.emitRouterStarted(payload.threadId, payload.routerModel);
    }
    const startTime = Date.now();
    const candidates = resolveVideoAttachmentCandidates(
      payload,
      context,
      this.buildCandidateChain(payload, payload.routingMode),
      hasVideoAttachment(context)
        ? await this.attachmentDelivery?.resolveVideoRouting(
            payload.selectedProvider,
            payload.selectedModel,
          )
        : undefined,
    );
    const userPrompt = extractUserPrompt(context);
    const executionOptions = await this.applyQuotaCeiling(
      context.userId,
      userPrompt,
      resolveExecutionOptions(
        payload,
        userPrompt,
        threadSettings,
        crawlRetrieval,
        hasGroundingMaterial(context),
      ),
    );
    const baseExecutionContext = buildExecutionContext(context, executionOptions.fastPathEnabled);
    const searched = await this.maybeRunSearchFirst(payload, baseExecutionContext, userPrompt);
    const { searchOutcome } = searched;
    const executionContext = withToolHonestyNote(
      searched.executionContext,
      payload.selectedProvider,
    );
    this.logger.debug(`execute: built candidate chain with ${String(candidates.length)} providers`);
    this.logger.debug(
      `execute: options fastPath=${String(executionOptions.fastPathEnabled)} maxOutputTokens=${String(executionOptions.maxOutputTokens)}`,
    );
    return { startTime, candidates, userPrompt, executionOptions, executionContext, searchOutcome };
  }

  private buildCandidateChain(
    payload: MessageRoutedData,
    routingMode: string,
  ): Array<{ provider: string; model: string }> {
    const candidates: Array<{ provider: string; model: string }> = [
      { provider: payload.selectedProvider, model: payload.selectedModel },
    ];

    // A picked model: the pick, then at most two substitutes routing-service
    // ranked for it (same provider first, never a silent pricier one).
    if (routingMode === 'MANUAL_MODEL') {
      return pickedModelCandidateChain(payload).map(({ provider, model }) => ({ provider, model }));
    }

    // Use the full fallback chain from the routing service when available
    if (payload.fallbackChain && payload.fallbackChain.length > 0) {
      for (const entry of payload.fallbackChain) {
        if (!candidates.some((c) => c.provider === entry.provider && c.model === entry.model)) {
          candidates.push({ provider: entry.provider, model: entry.model });
        }
      }
    } else if (payload.fallbackProvider && payload.fallbackModel) {
      candidates.push({ provider: payload.fallbackProvider, model: payload.fallbackModel });
    }

    // Never add cloud providers for privacy-sensitive routing modes
    if (LOCAL_ONLY_ROUTING_MODES.has(routingMode)) {
      this.logger.debug(
        `buildCandidateChain: skipping cloud providers — routingMode=${routingMode}`,
      );
      return candidates;
    }

    return candidates;
  }

  /**
   * Clamps the reply to what the user's daily allowance can still pay for.
   *
   * The entry gate already refuses a request that cannot afford its own prompt.
   * This is the other half: an ADMITTED request must not overrun either. Before
   * this, a user one token from their limit could still receive a 1,600-token
   * essay, and the whole cost landed on the counter afterwards — the overrun
   * was the entire size of the last answer, with no bound on it.
   *
   * Takes the SMALLER of the existing ceiling and the quota ceiling, so a
   * fast-path or thread-level cap is never widened by this.
   */
  async applyQuotaCeiling(
    userId: string | undefined,
    userPrompt: string,
    options: ExecutionOptions,
  ): Promise<ExecutionOptions> {
    if (userId === undefined) {
      return options;
    }
    const quotaCeiling = await this.accessControlService.resolveOutputCeiling(
      userId,
      estimateTokensFromText(userPrompt),
    );
    if (quotaCeiling === null) {
      return options;
    }
    // `quotaCeiling` is a monthly/daily ALLOWANCE headroom, not a valid
    // per-reply output size — a user with a large plan and a nearly-untouched
    // window can have millions of tokens remaining. Sent straight through as
    // `max_tokens`/`num_predict`, that value exceeded every model's actual
    // output capacity and every provider call failed outright (glm-5.3,
    // kimi-k3: "max_tokens exceeds model's maximum output tokens", 2026-09-23).
    // Bound it by the same HARD ceiling `resolveMaxOutputTokens` already
    // applies to an explicit thread cap, so a big quota can never widen a
    // single reply past what a provider will accept.
    const boundedQuotaCeiling = Math.min(quotaCeiling, HARD_MAX_OUTPUT_TOKENS);
    const existing = options.maxOutputTokens;
    const ceiling =
      existing === undefined ? boundedQuotaCeiling : Math.min(existing, boundedQuotaCeiling);
    if (ceiling !== existing) {
      this.logger.debug(
        `applyQuotaCeiling: capping output to ${String(ceiling)} for the remaining daily allowance`,
      );
    }
    return { ...options, maxOutputTokens: ceiling };
  }

  // Phase 6 — SEARCH_FIRST execution. Activated only when the routing
  // decision explicitly selected SEARCH_FIRST. Search-service failures
  // ALWAYS degrade gracefully: returns the original context plus an
  // outcome record explaining why search did not apply.
  async maybeRunSearchFirst(
    payload: MessageRoutedData,
    executionContext: AssembledContext,
    userPrompt: string,
  ): Promise<{ executionContext: AssembledContext; searchOutcome: SearchFirstOutcome | null }> {
    if (payload.selectedWorkflow !== WORKFLOW_KIND_SEARCH_FIRST) {
      return { executionContext, searchOutcome: null };
    }
    const query = searchFirstQuery(executionContext, userPrompt);
    if (query === null) {
      this.logger.log(
        `maybeRunSearchFirst: no search for message ${payload.messageId} - research off or a connected-app turn`,
      );
      return { executionContext, searchOutcome: null };
    }
    this.logger.log(
      `maybeRunSearchFirst: SEARCH_FIRST workflow active for message ${payload.messageId}`,
    );
    const { context: enriched, outcome } = await this.searchFirstManager.run(
      query,
      executionContext,
    );
    const watched = await this.withSearchedVideos(
      enriched,
      payload.threadId,
      userPrompt,
      outcome.results.map((result) => result.url),
    );
    return { executionContext: watched, searchOutcome: outcome };
  }
}
