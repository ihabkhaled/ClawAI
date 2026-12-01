import { Injectable, Logger } from '@nestjs/common';
import {
  HighlightModelApiStyle,
  type HighlightPlatformModelRef,
  platformModelApiStyleFor,
} from '@claw/shared-types';
import {
  assertSafeRequestUrl,
  declaredHost,
  geminiThinkingSetting,
  unreportedOutputTokens,
} from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  GEMINI_DEFAULT_BASE_URL,
  OLLAMA_CONNECTOR,
  OLLAMA_DEFAULT_BASE_URL,
} from '../../../processing/constants/processing.constants';
import { ollamaBase, openAiCompatBase } from '../../../processing/utilities/model-url.utility';
import {
  HIGHLIGHT_CONNECTOR_CONFIG_CACHE_MS,
  HIGHLIGHT_CONNECTOR_CONFIG_PATH,
  HIGHLIGHT_CONNECTOR_CONFIG_TIMEOUT_MS,
  HIGHLIGHT_GEMINI_CONNECTOR,
  HIGHLIGHT_PLATFORM_CALL_TIMEOUT_MS,
} from '../constants/highlight-models.constants';
import { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import {
  highlightConnectorConfigSchema,
  highlightOllamaReplySchema,
  highlightOpenAiReplySchema,
} from '../schemas/highlight-model-service.schema';
import type {
  HighlightConnectorConfig,
  HighlightPlatformDialRequest,
  HighlightPlatformOutcome,
} from '../types/highlight-models.types';
import {
  highlightStatusOutcome,
  isHighlightNotSentError,
} from '../utilities/highlight-call-failure.utility';

/**
 * A platform-paid call with several images: the connector's own key, never a user's wallet. Never
 * logs a prompt, an image, a reply or a key.
 */
@Injectable()
export class HighlightPlatformModelClient {
  private readonly logger = new Logger(HighlightPlatformModelClient.name);
  private readonly configs = new Map<
    string,
    { value: HighlightConnectorConfig; expiresAt: number }
  >();

  /** Null when the connector is not configured: nothing was called. */
  async complete(
    ref: HighlightPlatformModelRef,
    request: HighlightPlatformDialRequest,
  ): Promise<HighlightPlatformOutcome | null> {
    const config = await this.configFor(ref.connector);
    if (config === null) return null;
    // The connector decides the request shape; the stored style only speaks for one it cannot name.
    const isOllama =
      (platformModelApiStyleFor(ref.connector) ?? ref.style) === HighlightModelApiStyle.OLLAMA;
    const base = this.baseUrl(ref.connector, isOllama, config.baseUrl);
    const url = `${base}${isOllama ? '/chat' : '/chat/completions'}`;
    assertSafeRequestUrl(url, declaredHost(base));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify(
          isOllama ? this.ollamaBody(ref, request) : this.openAiBody(ref, request),
        ),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(HIGHLIGHT_PLATFORM_CALL_TIMEOUT_MS),
        ]),
      });
      if (!response.ok) {
        this.logger.warn(
          `platform model ${ref.connector}:${ref.model} status=${String(response.status)}`,
        );
        return highlightStatusOutcome(response.status, null);
      }
      return this.answer(isOllama, await response.json().catch(() => null));
    } catch (error: unknown) {
      this.logger.warn(`platform model ${ref.connector}:${ref.model} got no answer`);
      return isHighlightNotSentError(error)
        ? { kind: HighlightChatOutcomeKind.NOT_SENT }
        : { kind: HighlightChatOutcomeKind.UNKNOWN };
    }
  }

  private baseUrl(connector: string, isOllama: boolean, configured: string): string {
    if (isOllama) return ollamaBase(configured);
    // Only Gemini keeps its OpenAI-compatible surface under `/openai`.
    return connector === HIGHLIGHT_GEMINI_CONNECTOR
      ? openAiCompatBase(configured)
      : configured.replace(/\/$/u, '');
  }

  private answer(isOllama: boolean, json: unknown): HighlightPlatformOutcome {
    if (isOllama) {
      const parsed = highlightOllamaReplySchema.safeParse(json);
      return parsed.success
        ? {
            kind: HighlightChatOutcomeKind.OK,
            answer: {
              content: parsed.data.message.content,
              inputTokens: parsed.data.prompt_eval_count ?? null,
              outputTokens: parsed.data.eval_count ?? null,
            },
          }
        : { kind: HighlightChatOutcomeKind.UNKNOWN };
    }
    const parsed = highlightOpenAiReplySchema.safeParse(json);
    return parsed.success
      ? {
          kind: HighlightChatOutcomeKind.OK,
          answer: {
            content: parsed.data.choices[0]?.message.content ?? '',
            inputTokens: parsed.data.usage?.prompt_tokens ?? null,
            outputTokens: parsed.data.usage?.completion_tokens ?? null,
            unreportedOutputTokens: unreportedOutputTokens(json),
          },
        }
      : { kind: HighlightChatOutcomeKind.UNKNOWN };
  }

  private openAiBody(
    ref: HighlightPlatformModelRef,
    request: HighlightPlatformDialRequest,
  ): Record<string, unknown> {
    const content =
      request.images.length === 0
        ? request.prompt.user
        : [
            { type: 'text', text: request.prompt.user },
            ...request.images.map((image) => ({
              type: 'image_url',
              image_url: { url: `data:image/jpeg;base64,${image.base64}` },
            })),
          ];
    const thinking = geminiThinkingSetting(ref.connector, ref.model);
    return {
      model: ref.model,
      stream: false,
      max_tokens: request.maxOutputTokens + thinking.extraOutputTokens,
      ...(thinking.reasoningEffort === undefined
        ? {}
        : { reasoning_effort: thinking.reasoningEffort }),
      messages: [
        { role: 'system', content: request.prompt.system },
        { role: 'user', content },
      ],
    };
  }

  private ollamaBody(
    ref: HighlightPlatformModelRef,
    request: HighlightPlatformDialRequest,
  ): Record<string, unknown> {
    const images = request.images.map((image) => image.base64);
    return {
      model: ref.model,
      stream: false,
      think: false,
      options: { num_predict: request.maxOutputTokens },
      messages: [
        { role: 'system', content: request.prompt.system },
        { role: 'user', content: request.prompt.user, ...(images.length > 0 ? { images } : {}) },
      ],
    };
  }

  private async configFor(connector: string): Promise<HighlightConnectorConfig | null> {
    const cached = this.configs.get(connector);
    if (cached !== undefined && cached.expiresAt > Date.now()) return cached.value;
    const app = AppConfig.get();
    const url = `${app.CONNECTOR_SERVICE_URL}${HIGHLIGHT_CONNECTOR_CONFIG_PATH}?provider=${encodeURIComponent(connector)}`;
    assertSafeRequestUrl(url, declaredHost(app.CONNECTOR_SERVICE_URL));
    try {
      const response = await fetch(url, {
        redirect: 'error',
        headers: { Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}` },
        signal: AbortSignal.timeout(HIGHLIGHT_CONNECTOR_CONFIG_TIMEOUT_MS),
      });
      const parsed = response.ok
        ? highlightConnectorConfigSchema.safeParse(await response.json().catch(() => null))
        : null;
      if (parsed?.success !== true) return null;
      const fallback =
        connector === OLLAMA_CONNECTOR ? OLLAMA_DEFAULT_BASE_URL : GEMINI_DEFAULT_BASE_URL;
      const value = { apiKey: parsed.data.apiKey, baseUrl: parsed.data.baseUrl ?? fallback };
      this.configs.set(connector, {
        value,
        expiresAt: Date.now() + HIGHLIGHT_CONNECTOR_CONFIG_CACHE_MS,
      });
      return value;
    } catch {
      return null;
    }
  }
}
