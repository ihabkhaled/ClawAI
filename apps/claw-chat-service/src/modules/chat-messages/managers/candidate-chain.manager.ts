import { modelCanCallMediaTools } from '@claw/shared-utilities';
import { type Logger } from '@nestjs/common';
import {
  BusinessException,
  FileStillRunningError,
  PickedModelFailedException,
} from '../../../common/errors';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from '../types/execution.types';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import type {
  CandidateChainState,
  CandidateOutcome,
  PreparedExecution,
  RunCandidateArgs,
} from '../types/execution-outcome.types';
import { newCandidateChainState } from '../utilities/candidate-chain.utility';
import type { AttemptRecord } from '../types/fallback-executor.types';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { AssembledContext } from '../types/context.types';
import { type ChatStreamService } from '../services/chat-stream.service';
import { type AccessControlService } from '../services/access-control.service';
import { describeProviderErrorResponse } from '../utilities/provider-error-response.utility';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import {
  redactProviderText,
  sanitizeUserFacingErrorMessage,
} from '../utilities/provider-http-failure.utility';
import {
  describePickedModelFailure,
  isPickedModelTurn,
  isProviderWideFailure,
  isSubstitutableFailure,
  pickedCandidateSkipReason,
  pickedModelFallbackPart,
  suggestedModelsAfterFailure,
} from '../utilities/picked-model-fallback.utility';
import {
  creditFallbackPart,
  creditFallbackReason,
  creditFallbackStops,
  noteCreditRefusal,
  refusalSparesCheaperModels,
  skipsAfterCreditStop,
  skipsMeteredAfterRefusal,
} from '../utilities/credit-fallback.utility';
import { PROVIDER_REQUEST_FAILED_MESSAGE } from '../constants/provider-credit.constants';
import { buildChainFailureError, failExecution } from '../utilities/chain-failure.utility';
import {
  besideMediaContext,
  buildAttemptRecord,
  hasMadeMedia,
  isGenerationResponse,
  joinMediaAnswer,
  stampWorkflowMetadata,
  takesTextBesideMedia,
} from '../utilities/candidate-attempt.utility';
import { buildExecutionMetadata } from '../utilities/execution-options.utility';
import { isPaygRefusal } from '../utilities/payg-refusal.utility';
import type {
  CandidateChainDependencies,
  CandidateInvoker,
  MediaWithoutToolsCaller,
} from '../types/chat-execution-collaborators.types';
import { AnswerReviewManager } from './answer-review.manager';
import { CreditGuardManager } from './credit-guard.manager';
import { ExecutionPreparationManager } from './execution-preparation.manager';

/**
 * Runs a turn's candidates in order until one answers: which to skip, what a failure
 * means for the rest, and the error shown when all of them fail.
 */
export class CandidateChainManager {
  readonly preparation: ExecutionPreparationManager;
  private readonly review: AnswerReviewManager;
  private readonly creditGuard: CreditGuardManager;
  private readonly logger: Logger;
  private readonly chatStreamService: ChatStreamService;
  private readonly accessControlService: AccessControlService;
  private readonly invokeProviderWithProgress: CandidateInvoker;
  private readonly mediaWithoutTools: MediaWithoutToolsCaller;

  constructor(deps: CandidateChainDependencies) {
    this.logger = deps.logger;
    this.chatStreamService = deps.chatStreamService;
    this.accessControlService = deps.accessControlService;
    this.invokeProviderWithProgress = deps.invokeProviderWithProgress;
    this.mediaWithoutTools = deps.mediaWithoutTools;
    this.creditGuard = new CreditGuardManager(deps.logger, deps.accessControlService);
    this.preparation = new ExecutionPreparationManager(
      deps.logger,
      deps.chatStreamService,
      deps.accessControlService,
      deps.searchFirstManager,
      deps.attachmentDelivery,
      deps.withSearchedVideos,
    );
    this.review = new AnswerReviewManager(
      deps.logger,
      deps.chatStreamService,
      deps.qualityCheckManager,
      deps.judgeRefereeManager,
      deps.callProvider,
      deps.runJudgeRefereePipeline,
    );
  }

  async execute(
    payload: MessageRoutedData,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    crawlRetrieval?: CrawlRetrievalContext,
  ): Promise<LlmResponse> {
    const prepared = await this.preparation.prepareExecution(
      payload,
      context,
      threadSettings,
      crawlRetrieval,
    );
    const { candidates } = prepared;
    const chain = newCandidateChainState();

    // The first pass tries every candidate in order. The AUTO credit guard may set a paid one
    // aside (it would spend purchased credit and an included model can answer); a second pass
    // then runs those, so credit is spent last and only when nothing included answered.
    let pass = candidates.map((_, index) => index);
    while (pass.length > 0) {
      for (const i of pass) {
        const candidate = candidates.at(i);
        if (!candidate || this.skipChainCandidate(candidate, i, payload, chain)) {
          continue;
        }
        if (
          (await this.creditGuard.verdictFor(
            candidate,
            i,
            candidates,
            payload,
            chain,
            context.userId,
          )) !== 'RUN'
        ) {
          continue;
        }
        this.logger.debug(
          `execute: trying candidate ${String(i + 1)}/${String(candidates.length)} - ${candidate.provider}/${candidate.model}`,
        );
        const attemptStartedAt = new Date().toISOString();
        const attemptStartMs = Date.now();
        const outcome = await this.runCandidate({
          candidate,
          candidateIndex: i,
          candidates,
          payload,
          context,
          executionContext: prepared.executionContext,
          executionOptions: prepared.executionOptions,
          threadSettings,
          startTime: prepared.startTime,
          userPrompt: prepared.userPrompt,
          reRouteAttempt: chain.reRouteAttempt,
          reRouteReasons: chain.reRouteReasons,
        });
        chain.attempts.push(
          buildAttemptRecord(candidate, i, attemptStartedAt, attemptStartMs, outcome),
        );
        if (outcome.kind === 'success') {
          return this.succeedChain(outcome.response, candidate, i, payload, prepared, chain);
        }
        await this.absorbChainFailure(outcome, candidate, i, payload, chain, context.userId);
      }
      pass = chain.creditGuardDeferred;
      chain.creditGuardDeferred = [];
      chain.creditGuardReleased = true;
    }

    // A chain that ended on a credit refusal shows that refusal (the upgrade
    // notice), not a list of models to retry: none of them was the problem.
    return isPickedModelTurn(payload) && chain.creditRefusal === null
      ? this.failPickedModelExecution(
          chain.lastError,
          chain.attempts,
          payload,
          chain.failedProviders,
        )
      : failExecution(chain.creditRefusal ?? chain.lastError, chain.attempts);
  }

  // True when this candidate must not be dialled. A candidate that goes ahead on
  // a picked-model turn also uses up one substitute.
  private skipChainCandidate(
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    chain: CandidateChainState,
  ): boolean {
    const label = `${candidate.provider}/${candidate.model}`;
    if (skipsAfterCreditStop(chain.creditStopped)) {
      this.logger.debug(`execute: skipping ${label} (credit refused and the user chose to stop)`);
      return true;
    }
    if (chain.creditRefusedProviders.has(candidate.provider.toUpperCase())) {
      this.logger.debug(`execute: skipping ${label} (credit already refused for this provider)`);
      return true;
    }
    if (skipsMeteredAfterRefusal(chain.creditGone, candidate)) {
      this.logger.debug(
        `execute: skipping ${label} (credit already refused, only included models can answer)`,
      );
      return true;
    }
    if (isPickedModelTurn(payload) && index > 0) {
      const skip = pickedCandidateSkipReason(
        candidate,
        chain.failedProviders,
        chain.substituteAttempts,
      );
      if (skip !== null) {
        this.logger.debug(`execute: skipping substitute ${label} (${skip})`);
        return true;
      }
      chain.substituteAttempts++;
    }
    return false;
  }

  // The first answer that comes back ends the chain, stamped with how it got there.
  private succeedChain(
    response: LlmResponse,
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    prepared: PreparedExecution,
    chain: CandidateChainState,
  ): LlmResponse {
    // A real refusal explains the swap first; else the guard's own skip; and a paid AUTO answer
    // that reached purchased credit because nothing included answered says so (never silent).
    const creditAnswer = creditFallbackPart(
      chain.creditRefusalRecord ?? chain.creditGuardSkipRecord,
      candidate,
    );
    const spentLast = this.creditGuard.spentLastNotice(candidate, payload, chain);
    return stampWorkflowMetadata(
      {
        ...response,
        attempts: chain.attempts,
        // The credit notice already says why this model answered; a second
        // "X failed" notice would only repeat it.
        ...(creditAnswer.creditFallback === undefined
          ? pickedModelFallbackPart(payload, candidate, index, chain.attempts)
          : creditAnswer),
        ...(spentLast === undefined ? {} : { creditFallback: spentLast }),
      },
      payload,
      prepared.searchOutcome,
    );
  }

  // Records a candidate that did not answer, or throws when its failure ends the chain.
  private async absorbChainFailure(
    outcome: Exclude<CandidateOutcome, { kind: 'success' }>,
    candidate: { provider: string; model: string },
    index: number,
    payload: MessageRoutedData,
    chain: CandidateChainState,
    userId: string | undefined,
  ): Promise<void> {
    if (outcome.kind === 'reRoute') {
      chain.reRouteReasons = [...chain.reRouteReasons, ...outcome.reasons];
      chain.reRouteAttempt++;
      return;
    }
    if (isPaygRefusal(outcome.error)) {
      chain.creditRefusal ??= outcome.error;
      chain.creditRefusalRecord = noteCreditRefusal(
        chain.creditRefusalRecord,
        candidate,
        outcome.error,
      );
      chain.creditGone ||= !refusalSparesCheaperModels(creditFallbackReason(outcome.error));
      // A refusal costs nothing, so it must not use up the substitute allowance.
      if (isPickedModelTurn(payload) && index > 0) {
        chain.substituteAttempts--;
      }
      chain.creditRefusedProviders.add(candidate.provider.toUpperCase());
      chain.lastError = outcome.error;
      chain.creditStopped ||= await this.userChoseCreditStop(userId);
      return;
    }
    if (this.endsCandidateChain(outcome.error, payload, index)) {
      throw outcome.error;
    }
    if (isPickedModelTurn(payload) && isProviderWideFailure(outcome.error)) {
      chain.failedProviders.add(candidate.provider.toUpperCase());
    }
    chain.lastError = outcome.error;
  }

  /**
   * The user's choice when a credit model is used up (ADR-161). Read only once a refusal has
   * happened, so a turn that never meets one pays no lookup. Any failure to read it keeps
   * today's behaviour (FALLBACK): the setting can only ever narrow, never break, a turn.
   */
  private async userChoseCreditStop(userId: string | undefined): Promise<boolean> {
    if (userId === undefined || userId.length === 0) {
      return false;
    }
    try {
      return creditFallbackStops(await this.accessControlService.creditFallbackModeFor(userId));
    } catch (error: unknown) {
      this.logger.warn(
        `userChoseCreditStop: mode unreadable for user=${userId}, falling back — ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * Whether this failure ends the chain instead of moving to the next candidate.
   *
   * AUTO: a credit refusal does NOT end it (handled in the loop): the next
   * candidate may be an included or local model that needs no credit. When the
   * whole chain fails, the first refusal is the error shown, so the upgrade
   * notice is not buried behind whichever candidate happened to be last.
   *
   * A PICKED model (MANUAL_MODEL): a provider failure moves on to a substitute,
   * and so does a credit refusal (402, decided 2026-10-07): when the credit or
   * free requests are used up the turn moves to an included (no-credit) model and
   * the answer carries `creditFallback` so the user is told. Plan/exposure (403)
   * and quota (429) refusals are still the user's answer and are shown as
   * themselves. If no included model is on offer the credit refusal is what the
   * user sees, as before.
   */
  private endsCandidateChain(error: unknown, payload: MessageRoutedData, index: number): boolean {
    return isPickedModelTurn(payload) && index === 0 && !isSubstitutableFailure(error);
  }

  /**
   * Every candidate of a picked-model turn failed: one translated error that
   * names the pick and carries up to three usable models to retry with (none
   * already tried). The English sentence stays the chain's safe sentence.
   */
  private failPickedModelExecution(
    lastError: unknown,
    attempts: AttemptRecord[],
    payload: MessageRoutedData,
    failedProviders: ReadonlySet<string>,
  ): never {
    const base = buildChainFailureError(lastError, attempts);
    const suggestions = suggestedModelsAfterFailure(payload, attempts, failedProviders);
    // Nothing was tried after the pick and nothing is on offer: the pick's own
    // (already translated) error stands, exactly as before this feature.
    if (attempts.length <= 1 && suggestions.length === 0) {
      return failExecution(lastError, attempts);
    }
    const baseMessage = base instanceof Error ? base.message : PROVIDER_REQUEST_FAILED_MESSAGE;
    const error = new PickedModelFailedException(
      describePickedModelFailure(payload, attempts, baseMessage),
      payload.selectedProvider,
      payload.selectedModel,
      suggestions,
    );
    this.logger.warn(
      `failPickedModelExecution: ${payload.selectedProvider}/${payload.selectedModel} and ${String(Math.max(0, attempts.length - 1))} substitute(s) failed; suggesting ${error.suggestedModels.map((entry) => `${entry.provider}/${entry.model}`).join(',') || 'none'}`,
    );
    return failExecution(error, attempts);
  }

  private async runCandidate(args: RunCandidateArgs): Promise<CandidateOutcome> {
    try {
      const made = await this.madeWithoutTools(args);
      return made === undefined
        ? await this.runCandidateInner(args)
        : await this.answerBesideMedia(args, made);
    } catch (error: unknown) {
      const isWaiting = error instanceof FileStillRunningError;
      if (isWaiting || (error instanceof BusinessException && error.code === 'STREAM_CANCELLED')) {
        throw error;
      }
      this.emitCandidateFailure(
        error,
        args.candidate,
        args.candidateIndex,
        args.candidates,
        args.payload,
      );
      return { kind: 'failure', error };
    }
  }

  /** A backup that cannot be handed the media tools must not improvise "I have no tool". */
  private async madeWithoutTools(args: RunCandidateArgs): Promise<LlmResponse | undefined> {
    const { provider, model } = args.candidate;
    if (args.candidateIndex === 0 || modelCanCallMediaTools(provider, model)) return undefined;
    if (isGenerationProvider(provider)) return undefined;
    return this.mediaWithoutTools(
      args.candidate,
      args.executionContext,
      args.startTime,
      args.payload.routingMode,
    );
  }

  /**
   * The request may ask for more than the media ("a plan with a picture"), so the backup still writes it and the
   * cards go beside its text. Once the media exists, nothing the model does can lose it.
   */
  private async answerBesideMedia(
    args: RunCandidateArgs,
    made: LlmResponse,
  ): Promise<CandidateOutcome> {
    const alone: CandidateOutcome = {
      kind: 'success',
      response: { ...made, ...buildExecutionMetadata(args.executionOptions, false) },
    };
    if (!takesTextBesideMedia(made)) return alone;
    try {
      const text = await this.runCandidateInner({
        ...args,
        executionContext: besideMediaContext(args.executionContext),
      });
      return text.kind === 'success'
        ? { kind: 'success', response: joinMediaAnswer(made, text.response) }
        : alone;
    } catch (error: unknown) {
      if (error instanceof BusinessException && error.code === 'STREAM_CANCELLED') throw error;
      this.logger.warn(
        `answerBesideMedia: the text call failed, keeping the media - ${error instanceof Error ? error.message : 'error'}`,
      );
      return alone;
    }
  }

  private async runCandidateInner(args: RunCandidateArgs): Promise<CandidateOutcome> {
    const response = await this.invokeProviderWithProgress(
      args.candidate,
      args.executionContext,
      args.startTime,
      args.candidateIndex,
      args.threadSettings,
      args.payload,
      args.executionOptions,
    );
    const envelopeFailure = this.failOnProviderErrorEnvelope(response, args);
    if (envelopeFailure !== null) {
      return envelopeFailure;
    }
    if (response.finishReason === 'cancelled') {
      return {
        kind: 'success',
        response: {
          ...response,
          ...buildExecutionMetadata(args.executionOptions, false),
        },
      };
    }
    const escalation = await this.review.maybeEscalateFastPath(
      response,
      args.candidate,
      // What the first answer read, search-first results and its "already searched" mark included, so no second
      // search is paid for; only the fast path's citation trim is undone.
      { ...args.executionContext, workspaceCitations: args.context.workspaceCitations },
      args.payload,
      args.executionOptions,
      args.threadSettings,
      args.startTime,
      args.candidateIndex,
    );
    const finalProviderResponse = escalation.response;
    const fastPathEscalated = escalation.escalated;
    if (finalProviderResponse.finishReason === 'cancelled') {
      // Stop: no quality re-route and no review, each of which would call another model.
      return {
        kind: 'success',
        response: {
          ...finalProviderResponse,
          ...buildExecutionMetadata(args.executionOptions, fastPathEscalated),
        },
      };
    }

    if (isGenerationResponse(finalProviderResponse) || hasMadeMedia(finalProviderResponse)) {
      return {
        kind: 'success',
        response: {
          ...finalProviderResponse,
          ...buildExecutionMetadata(args.executionOptions, fastPathEscalated),
        },
      };
    }

    const qualityOutcome = this.review.evaluateQuality({
      response,
      finalProviderResponse,
      candidate: args.candidate,
      candidates: args.candidates,
      candidateIndex: args.candidateIndex,
      payload: args.payload,
      context: args.context,
      executionOptions: args.executionOptions,
      threadSettings: args.threadSettings,
      userPrompt: args.userPrompt,
      reRouteAttempt: args.reRouteAttempt,
      reRouteReasons: args.reRouteReasons,
    });
    return qualityOutcome.kind === 'reRoute'
      ? qualityOutcome
      : this.review.finalizeWithJudge(
          qualityOutcome.response,
          args.context,
          args.payload,
          args.threadSettings,
          args.executionOptions,
          fastPathEscalated,
        );
  }

  // A provider can answer 200 with an error body. Gemini returned a
  // RESOURCE_EXHAUSTED envelope that was stored and shown as the assistant's
  // reply, and because nothing threw, the chain never advanced to a provider
  // that was working. Treat it as this candidate failing so the next one runs.
  private failOnProviderErrorEnvelope(
    response: LlmResponse,
    args: RunCandidateArgs,
  ): CandidateOutcome | null {
    const turn = classifyModelTurn(response);
    // A reply with no text fails the candidate here too, whatever else came with it.
    if (
      turn.kind === ModelTurnKind.CANCELLED ||
      isGenerationResponse(response) ||
      (turn.hasText && turn.kind !== ModelTurnKind.PROVIDER_ERROR)
    ) {
      return null;
    }
    const reason = describeProviderErrorResponse(response.content);
    const error = new BusinessException(reason, 'PROVIDER_ERROR_RESPONSE');
    this.emitCandidateFailure(
      error,
      args.candidate,
      args.candidateIndex,
      args.candidates,
      args.payload,
    );
    return { kind: 'failure', error };
  }

  private emitCandidateFailure(
    error: unknown,
    candidate: { provider: string; model: string },
    candidateIndex: number,
    candidates: Array<{ provider: string; model: string }>,
    payload: MessageRoutedData,
  ): void {
    const rawMsg = error instanceof Error ? error.message : 'Unknown error';
    // The fallback-attempt event reaches the browser, and the log line a log
    // store three services can read — neither may carry a provider URL.
    const errorMsg = sanitizeUserFacingErrorMessage(rawMsg, PROVIDER_REQUEST_FAILED_MESSAGE);
    this.logger.warn(
      `Provider ${candidate.provider}/${candidate.model} failed (attempt ${String(candidateIndex + 1)}/${String(candidates.length)}): ${redactProviderText(rawMsg)}`,
    );
    const nextCandidate = candidates.at(candidateIndex + 1);
    this.chatStreamService.emitFallbackAttempt(payload.threadId, {
      failedProvider: candidate.provider,
      failedModel: candidate.model,
      error: errorMsg,
      attempt: candidateIndex + 1,
      totalCandidates: candidates.length,
      nextProvider: nextCandidate?.provider,
      nextModel: nextCandidate?.model,
    });
  }
}
