import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { DeepResearchReportCallOutcome, TokenLedgerContext } from '@claw/shared-types';

import { BusinessException, DeepResearchModelCallError } from '../../../common/errors';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import {
  CHARS_PER_TOKEN_ESTIMATE,
  DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
  DEEP_RESEARCH_MESSAGE_KEYS,
  DEEP_RESEARCH_PROMPT_FRAMING_TOKENS,
} from '../constants/deep-research.constants';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { AssembledContext } from '../types/context.types';
import type {
  DeepResearchModelCall,
  DeepResearchModelCallInput,
} from '../types/deep-research.types';
import type {
  DeepResearchCallEnd,
  DeepResearchFundedJob,
} from '../types/deep-research-report-funding.types';
import type { LlmResponse } from '../types/execution.types';
import type { PaygCallOptions } from '../types/payg.types';
import { callEndOf, isUnbilledRefusal } from '../utilities/deep-research-funding.utility';
import { isLimitRefusal } from '../utilities/deep-research-limit.utility';
import { promptTokenCeiling } from '../utilities/deep-research-report-budget.utility';
import { readingContext } from '../utilities/long-input.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { AccessControlService } from '../services/access-control.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { DeepResearchReportFundingManager } from './deep-research-report-funding.manager';
import { ModeExecutionGatewayManager } from './mode-execution-gateway.manager';

/**
 * One call of the report writer to the user's chosen model. It goes through `ModeExecutionGatewayManager`, so
 * `ChatExecutionManager.callProvider` (the token chokepoint) holds, calls and records the usage: the report counts
 * against the user's daily and monthly limits like any other chat spend (rule 59, claw-chat-service CLAUDE.md).
 * This class never records usage itself.
 *
 * A job that pays for its own report (`forRun` with the job) is the exception: each call is granted by
 * research-service first, the chokepoint then leaves the user's allowance and credit alone, and the call's real
 * tokens are booked on the job however it ended.
 *
 * The context is stripped to the instructions and the evidence prompt: the user's memories, files and other chats
 * are not part of a report, and the writer sees only the job's own sources.
 */
@Injectable()
export class DeepResearchModelRunnerManager {
  constructor(
    private readonly contextGateway: ChatContextGatewayManager,
    private readonly modeGateway: ModeExecutionGatewayManager,
    private readonly access: AccessControlService,
    // Absent: a job that pays for its own report cannot be written.
    @Optional() private readonly funding?: DeepResearchReportFundingManager,
  ) {}

  /** Binds one run's user and stop signal, and the job when it pays; the writer then calls it per section. */
  forRun(
    userId: string,
    signal: AbortSignal,
    payingJob?: DeepResearchFundedJob,
  ): DeepResearchModelCall {
    if (payingJob !== undefined) {
      return (input) => this.jobPaidCall(payingJob, signal, input);
    }
    return async (input) => {
      signal.throwIfAborted();
      // The token chokepoint records what a call spent but does not refuse a call: the plan's limit is asked where a
      // message is sent. A report sends none, so a Free user (20,000 a day) wrote 36,494 tokens before anyone looked
      // (fin-live-jobs job 11). Ask before every section; a 429 here ends the report as partial (isLimitRefusal).
      const promptTokens = Math.ceil(
        (input.system.length + input.prompt.length) / CHARS_PER_TOKEN_ESTIMATE,
      );
      if (!(await this.access.hasTokenQuotaRoom(userId, promptTokens + input.maxOutputTokens))) {
        throw new BusinessException(
          'Your AI allowance ran out while the report was being written.',
          DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
          HttpStatus.TOO_MANY_REQUESTS,
          DEEP_RESEARCH_MESSAGE_KEYS.allowanceTooSmall,
        );
      }
      const response = await this.dispatch({ userId, signal, input });
      if (!this.isUsable(response, signal)) {
        throw this.failureOf(response, signal);
      }
      return { content: response.content, provider: response.provider, model: response.model };
    };
  }

  /** One call the job pays for: granted, made once, and booked with what it really used. */
  private async jobPaidCall(
    job: DeepResearchFundedJob,
    signal: AbortSignal,
    input: DeepResearchModelCallInput,
  ): Promise<{ content: string; provider: string; model: string }> {
    signal.throwIfAborted();
    if (this.funding === undefined) {
      throw new Error('no funding: the job cannot pay for a model call');
    }
    const granted = await this.funding.open(job, {
      provider: input.provider,
      model: input.model,
      promptTokens:
        promptTokenCeiling(input.system) +
        promptTokenCeiling(input.prompt) +
        DEEP_RESEARCH_PROMPT_FRAMING_TOKENS,
      maxOutputTokens: input.maxOutputTokens,
    });
    let sent = false;
    let end: DeepResearchCallEnd = { outcome: DeepResearchReportCallOutcome.UNUSABLE };
    try {
      const response = await this.dispatch({
        userId: job.userId,
        signal,
        input: { ...input, maxOutputTokens: granted.funding.maxOutputTokens },
        paygCall: { jobFunding: granted.funding },
        onSent: () => {
          sent = true;
        },
      });
      sent = true;
      const usable = this.isUsable(response, signal);
      end = callEndOf(response, usable, StreamCancellationService.wasStoppedByOwner(signal));
      if (!usable) {
        throw this.failureOf(response, signal);
      }
      return { content: response.content, provider: response.provider, model: response.model };
    } catch (error: unknown) {
      if (!sent || isUnbilledRefusal(error)) {
        end = { outcome: DeepResearchReportCallOutcome.NOT_SENT };
      }
      // A provider's own 429 or 402 is this model failing, not the person's limit: another model may still write.
      throw isLimitRefusal(error)
        ? new DeepResearchModelCallError(`the model refused the call (${String(error)})`, false)
        : error;
    } finally {
      await this.funding.close(job, granted, end);
    }
  }

  private async dispatch(call: {
    userId: string;
    signal: AbortSignal;
    input: DeepResearchModelCallInput;
    paygCall?: PaygCallOptions;
    onSent?: () => void;
  }): Promise<LlmResponse> {
    const { userId, signal, input, paygCall, onSent } = call;
    const bundle = await this.contextGateway.build({
      userId,
      threadId: null,
      surface: ChatSurface.DEEP_RESEARCH,
      provider: input.provider,
      model: input.model,
      maxOutputTokens: input.maxOutputTokens,
    });
    const context: AssembledContext = {
      ...readingContext(bundle.context, []),
      systemPrompt: input.system,
      callAbortSignal: signal,
      ...(onSent === undefined ? {} : { onProviderDispatch: onSent }),
    };
    return this.modeGateway.run({
      bundle: { ...bundle, context },
      prompt: input.prompt,
      provider: input.provider,
      model: input.model,
      ledgerContext: TokenLedgerContext.CHAT,
      executionOptions: {
        fastPathEnabled: false,
        applyShortResponseConstraint: false,
        maxOutputTokens: input.maxOutputTokens,
      },
      ...(paygCall === undefined ? {} : { paygCall }),
    });
  }

  private isUsable(response: LlmResponse, signal: AbortSignal): boolean {
    const { kind, hasText } = classifyModelTurn(response);
    return (
      hasText &&
      !signal.aborted &&
      kind !== ModelTurnKind.CANCELLED &&
      kind !== ModelTurnKind.PROVIDER_ERROR &&
      kind !== ModelTurnKind.REFUSED
    );
  }

  private failureOf(response: LlmResponse, signal: AbortSignal): DeepResearchModelCallError {
    const { kind } = classifyModelTurn(response);
    return kind === ModelTurnKind.CANCELLED || signal.aborted
      ? new DeepResearchModelCallError('stopped', true)
      : new DeepResearchModelCallError(`the model gave no usable text (${kind})`, false);
  }
}
