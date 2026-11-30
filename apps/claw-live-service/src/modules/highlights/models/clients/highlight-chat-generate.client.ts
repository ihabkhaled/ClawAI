import { Injectable, Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_GENERATE_PATH,
  HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS,
  HIGHLIGHT_CHAT_WORKFLOW_PREFIX,
} from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import {
  highlightChatErrorSchema,
  highlightChatReplySchema,
} from '../schemas/highlight-model-service.schema';
import type {
  HighlightChatGenerateBody,
  HighlightChatOutcome,
} from '../types/highlight-models.types';
import {
  highlightStatusOutcome,
  isHighlightNotSentError,
} from '../utilities/highlight-call-failure.utility';

/**
 * One call to a user's pick through chat-service as HIGHLIGHT_MODELS: chat checks the pick, and for
 * a paid job holds, settles and releases; with `platformPaid` it takes nothing from the user. Never
 * logs a prompt, an image or a reply.
 */
@Injectable()
export class HighlightChatGenerateClient {
  private readonly logger = new Logger(HighlightChatGenerateClient.name);

  async generate<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    chatRequestId: string,
    userPrompt: string,
    platformPaid = false,
  ): Promise<HighlightChatOutcome> {
    const base = AppConfig.get().CHAT_SERVICE_URL;
    const url = `${base}${HIGHLIGHT_CHAT_GENERATE_PATH}`;
    assertSafeRequestUrl(url, declaredHost(base));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({
          ...this.body(request, chatRequestId, userPrompt),
          // chat takes the literal true only; a paid call leaves the field out.
          ...(platformPaid ? { platformPaid: true } : {}),
        }),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS),
        ]),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = highlightChatErrorSchema.safeParse(payload);
        const code = error.success ? (error.data.code ?? null) : null;
        this.logger.warn(
          `pick call refused requestId=${chatRequestId} status=${String(response.status)} code=${code ?? 'none'}`,
        );
        return highlightStatusOutcome(response.status, code);
      }
      return this.answer(payload);
    } catch (error: unknown) {
      this.logger.warn(`pick call got no answer requestId=${chatRequestId}`);
      return isHighlightNotSentError(error)
        ? { kind: HighlightChatOutcomeKind.NOT_SENT }
        : { kind: HighlightChatOutcomeKind.UNKNOWN };
    }
  }

  private answer(payload: unknown): HighlightChatOutcome {
    const parsed = highlightChatReplySchema.safeParse(payload);
    if (!parsed.success) return { kind: HighlightChatOutcomeKind.UNKNOWN };
    const { content, inputTokens, outputTokens, clamped, costMicroUsd, platformPaid } = parsed.data;
    return {
      kind: HighlightChatOutcomeKind.OK,
      answer: {
        content,
        inputTokens: inputTokens ?? null,
        outputTokens: outputTokens ?? null,
        clamped,
        platformPaid,
        costMicroUsd: costMicroUsd === undefined ? null : BigInt(costMicroUsd),
      },
    };
  }

  private body<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    chatRequestId: string,
    userPrompt: string,
  ): HighlightChatGenerateBody {
    return {
      userId: request.userId,
      requestId: chatRequestId,
      surface: PaygSurface.HIGHLIGHT_MODELS,
      provider: request.provider,
      model: request.model,
      systemPrompt: request.prompt.system,
      userPrompt,
      maxTokens: request.maxOutputTokens,
      thinking: false,
      workflow: `${HIGHLIGHT_CHAT_WORKFLOW_PREFIX}${request.stage.toLowerCase()}`,
      ...(request.images.length === 0 ? {} : { images: [...request.images] }),
    };
  }
}
