import { Injectable, Logger } from '@nestjs/common';
import { type HighlightModelRef, PaygSurface } from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import type { HighlightPickedModelRequest } from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_CHAT_CALLER_SETTLEMENT,
  HIGHLIGHT_CHAT_GENERATE_PATH,
  HIGHLIGHT_CHAT_GENERATE_TIMEOUT_MS,
  HIGHLIGHT_CHAT_SETTLE_PATH,
  HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS,
  HIGHLIGHT_CHAT_WORKFLOW_PREFIX,
} from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import type { HighlightSettlementVerdict } from '../enums/highlight-settlement-verdict.enum';
import {
  highlightChatErrorSchema,
  highlightChatReplySchema,
  highlightChatSettleReplySchema,
} from '../schemas/highlight-model-service.schema';
import type {
  HighlightChatGenerateBody,
  HighlightChatOutcome,
  HighlightHeldReply,
  HighlightSettleAnswer,
} from '../types/highlight-models.types';
import {
  highlightStatusOutcome,
  isHighlightNotSentError,
} from '../utilities/highlight-call-failure.utility';

/**
 * One call to a user's pick through chat-service as HIGHLIGHT_MODELS: chat checks the pick, and for
 * a paid job takes the hold and leaves it open (`settlement: 'CALLER'`, ADR-250) until `settle`
 * charges or releases it; with `platformPaid` it takes nothing from the user. Never logs a prompt,
 * an image or a reply.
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
    // A job stopped while this pick was being prepared: nothing is sent, so nobody was billed.
    if (request.signal.aborted) return { kind: HighlightChatOutcomeKind.NOT_SENT };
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
          ...(platformPaid
            ? { platformPaid: true }
            : { settlement: HIGHLIGHT_CHAT_CALLER_SETTLEMENT }),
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

  /**
   * Charges or releases the hold of one reply. A repeat moves no money (auth settles a hold once).
   * Null when chat did not confirm anything: the hold may still be open.
   */
  async settle(
    userId: string,
    pending: HighlightHeldReply,
    model: HighlightModelRef,
    verdict: HighlightSettlementVerdict,
  ): Promise<HighlightSettleAnswer | null> {
    const base = AppConfig.get().CHAT_SERVICE_URL;
    const url = `${base}${HIGHLIGHT_CHAT_SETTLE_PATH}`;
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
          userId,
          requestId: pending.chatRequestId,
          surface: PaygSurface.HIGHLIGHT_MODELS,
          provider: model.provider,
          model: model.model,
          verdict,
          settlement: pending.settlement,
        }),
        signal: AbortSignal.timeout(HIGHLIGHT_CHAT_SETTLE_TIMEOUT_MS),
      });
      const parsed = highlightChatSettleReplySchema.safeParse(
        response.ok ? await response.json().catch(() => null) : null,
      );
      if (!parsed.success) {
        this.logger.warn(
          `settle not confirmed requestId=${pending.chatRequestId} status=${String(response.status)} verdict=${verdict}`,
        );
        return null;
      }
      const { settled, costMicroUsd } = parsed.data;
      return {
        settled,
        costMicroUsd: costMicroUsd === undefined ? null : BigInt(costMicroUsd),
      };
    } catch {
      this.logger.warn(
        `settle got no answer requestId=${pending.chatRequestId} verdict=${verdict}`,
      );
      return null;
    }
  }

  private answer(payload: unknown): HighlightChatOutcome {
    const parsed = highlightChatReplySchema.safeParse(payload);
    if (!parsed.success) return { kind: HighlightChatOutcomeKind.UNKNOWN };
    const { content, inputTokens, outputTokens, clamped, costMicroUsd, platformPaid } = parsed.data;
    const { unreportedOutputTokens, settlement } = parsed.data;
    return {
      kind: HighlightChatOutcomeKind.OK,
      answer: {
        content,
        inputTokens: inputTokens ?? null,
        outputTokens: outputTokens ?? null,
        ...(unreportedOutputTokens === undefined ? {} : { unreportedOutputTokens }),
        clamped,
        platformPaid,
        costMicroUsd: costMicroUsd === undefined ? null : BigInt(costMicroUsd),
        settlement: settlement ?? null,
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
