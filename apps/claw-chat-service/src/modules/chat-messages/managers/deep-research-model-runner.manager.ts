import { Injectable } from '@nestjs/common';
import { TokenLedgerContext } from '@claw/shared-types';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { DeepResearchModelCall } from '../types/deep-research.types';
import { readingContext } from '../utilities/long-input.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { ModeExecutionGatewayManager } from './mode-execution-gateway.manager';

/** A model call of the report writer that gave no usable text. `stopped` is the user's Stop. */
export class DeepResearchModelCallError extends Error {
  constructor(
    message: string,
    readonly stopped: boolean,
  ) {
    super(message);
  }
}

/**
 * One call of the report writer to the user's chosen model. It goes through `ModeExecutionGatewayManager`, so
 * `ChatExecutionManager.callProvider` (the token chokepoint) holds, calls and records the usage: the report counts
 * against the user's daily and monthly limits like any other chat spend (rule 59, claw-chat-service CLAUDE.md).
 * This class never records usage itself.
 *
 * The context is stripped to the instructions and the evidence prompt: the user's memories, files and other chats
 * are not part of a report, and the writer sees only the job's own sources.
 */
@Injectable()
export class DeepResearchModelRunnerManager {
  constructor(
    private readonly contextGateway: ChatContextGatewayManager,
    private readonly modeGateway: ModeExecutionGatewayManager,
  ) {}

  /** Binds one run's user and stop signal; the writer then calls it per section. */
  forRun(userId: string, signal: AbortSignal): DeepResearchModelCall {
    return async (input) => {
      signal.throwIfAborted();
      const bundle = await this.contextGateway.build({
        userId,
        threadId: null,
        surface: ChatSurface.DEEP_RESEARCH,
        provider: input.provider,
        model: input.model,
        maxOutputTokens: input.maxOutputTokens,
      });
      const context = {
        ...readingContext(bundle.context, []),
        systemPrompt: input.system,
        callAbortSignal: signal,
      };
      const response = await this.modeGateway.run({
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
      });
      const turn = classifyModelTurn(response);
      if (turn.kind === ModelTurnKind.CANCELLED || signal.aborted) {
        throw new DeepResearchModelCallError('stopped', true);
      }
      if (
        !turn.hasText ||
        turn.kind === ModelTurnKind.PROVIDER_ERROR ||
        turn.kind === ModelTurnKind.REFUSED
      ) {
        throw new DeepResearchModelCallError(`the model gave no usable text (${turn.kind})`, false);
      }
      return { content: response.content, provider: response.provider, model: response.model };
    };
  }
}
