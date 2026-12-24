import { SPEED_PATH_ANTHROPIC_SPEED, SPEED_PATH_OPENAI_SERVICE_TIER } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import { ANTHROPIC_PROVIDER, GEMINI_PROVIDER } from '../../../common/constants';
import type { OpenAiChatMessage, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { AiStreamProtocol, ProviderToolDialect, ToolChoiceMode } from '../../../common/enums';
import { hasNativeAudioDelivery } from './native-audio.utility';
import { hasVideoAttachment } from './video-attachment-routing.utility';
import {
  FAST_PATH_RESPONSE_CONSTRAINT,
  HARD_MAX_OUTPUT_TOKENS,
} from '../constants/execution-fast-path.constants';
import type { ExecutionOptions } from '../types/execution-options.types';

// Which request shape a provider call takes, and the pure pieces every body builder shares.

// True when this call is carrying a Runtime V2 tool catalog at all. Used to
// steer away from request shapes that cannot express our schemas.
export function hasNativeToolCatalog(executionOptions: ExecutionOptions | undefined): boolean {
  return (
    AppConfig.get().CHAT_NATIVE_TOOL_CALLING_ENABLED &&
    (executionOptions?.toolCatalog?.length ?? 0) > 0
  );
}

export function resolveToolChoiceMode(
  executionOptions: ExecutionOptions | undefined,
): ToolChoiceMode {
  return executionOptions?.toolChoice ?? ToolChoiceMode.AUTO;
}

// F093: true when this call goes to Anthropic's own Messages endpoint. Set by
// the chokepoints (applyPromptCaching), never by the provider name alone.
export function usesAnthropicNativeTransport(
  provider: string,
  executionOptions: ExecutionOptions | undefined,
): boolean {
  return provider === ANTHROPIC_PROVIDER && executionOptions?.anthropicPromptCache === true;
}

/**
 * Whether this call is sent as Gemini's native generateContent body. A turn
 * carrying a native tool catalog never is (the native schema subset rejects
 * the tool schemas), so body, URL, headers and parser all read this one
 * answer.
 */
export function usesGeminiNativeBody(
  provider: string,
  context: AssembledContext,
  executionOptions: ExecutionOptions | undefined,
): boolean {
  return (
    !hasNativeToolCatalog(executionOptions) &&
    shouldUseGeminiNativeRequest(provider, context, executionOptions)
  );
}

export function shouldUseGeminiNativeRequest(
  provider: string,
  context: AssembledContext,
  executionOptions?: ExecutionOptions,
): boolean {
  return (
    provider === GEMINI_PROVIDER &&
    // Gemini's own search and code tools exist only on the native body.
    (executionOptions?.geminiServerTools !== undefined ||
      AppConfig.get().ENABLE_GEMINI_FILES_API ||
      hasVideoAttachment(context) ||
      // A NATIVE_AUDIO decision is only true if the audio really rides the
      // payload, and only the native request carries it (rule 42 item 22).
      hasNativeAudioDelivery(context))
  );
}

export function toolDialectForProtocol(protocol: AiStreamProtocol): ProviderToolDialect {
  if (protocol === AiStreamProtocol.OLLAMA_NDJSON) {
    return ProviderToolDialect.OLLAMA;
  }
  return protocol === AiStreamProtocol.ANTHROPIC_SSE
    ? ProviderToolDialect.ANTHROPIC
    : ProviderToolDialect.OPENAI;
}

export function speedPathForProtocol(protocol: AiStreamProtocol): string | undefined {
  if (protocol === AiStreamProtocol.OLLAMA_NDJSON) {
    return undefined;
  }
  return protocol === AiStreamProtocol.ANTHROPIC_SSE
    ? SPEED_PATH_ANTHROPIC_SPEED
    : SPEED_PATH_OPENAI_SERVICE_TIER;
}

// Only the cached body moves the tail to the end of the conversation; any other
// body keeps it as the last part of the one system message.
export function splitSystemTail(
  context: AssembledContext,
  promptCache: boolean,
): { stableContext: AssembledContext; systemTail: string } {
  const systemTail = promptCache ? (context.systemPromptTail ?? '') : '';
  return systemTail.length > 0
    ? { stableContext: { ...context, systemPromptTail: null }, systemTail }
    : { stableContext: context, systemTail: '' };
}

// The `system` value of an Anthropic body: one block per part when the prompt
// cache is on and there are several parts, the joined string otherwise, and
// undefined when there is no system text at all.
export function selectAnthropicSystemValue(
  promptCache: boolean,
  system: string,
  systemTexts: string[],
): string | Array<{ type: 'text'; text: string }> | undefined {
  if (promptCache && systemTexts.length > 1) {
    return systemTexts.map((text) => ({ type: 'text' as const, text }));
  }
  return system.length > 0 ? system : undefined;
}

// `system` is every system part joined into one string; `systemTexts` is the
// same parts before joining, in order, for callers that keep them as blocks.
export function partitionAnthropicSystem(messages: OpenAiChatMessage[]): {
  system: string;
  systemTexts: string[];
  conversation: OpenAiChatMessage[];
} {
  const systemTexts: string[] = [];
  const conversation: OpenAiChatMessage[] = [];
  for (const message of messages) {
    if (message.role.toLowerCase() === 'system') {
      const text =
        typeof message.content === 'string'
          ? message.content
          : message.content
              .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
              .map((p) => p.text)
              .join('\n');
      if (text.length > 0) {
        systemTexts.push(text);
      }
      continue;
    }
    conversation.push(message);
  }
  return { system: systemTexts.join('\n'), systemTexts, conversation };
}

export function applyShortConstraintToOpenAiMessages(
  messages: OpenAiChatMessage[],
  executionOptions: ExecutionOptions | undefined,
): OpenAiChatMessage[] {
  return executionOptions?.applyShortResponseConstraint !== true
    ? messages
    : [{ role: 'system', content: FAST_PATH_RESPONSE_CONSTRAINT }, ...messages];
}

export function resolveBoundedMaxTokens(
  threadSettings: ThreadSettings | undefined,
  executionOptions: ExecutionOptions | undefined,
): number | undefined {
  if (executionOptions?.maxOutputTokens !== undefined) {
    return executionOptions.maxOutputTokens;
  }
  return threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
    ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
    : undefined;
}

export function resolveGeminiFileIdForUpload(
  context: AssembledContext,
  data: Buffer,
  mimeType: string,
): string {
  const base64 = data.toString('base64');
  for (const file of context.fileContents) {
    if (file.mimeType === mimeType && file.content === base64) {
      return file.id;
    }
  }
  // Fall back to a content-derived id so identical bytes still dedupe in
  // the cache even when the file is not in `context.fileContents` (e.g.
  // synthesised image_url from a tool call).
  return `inline:${mimeType}:${base64.length}:${base64.slice(0, 16)}`;
}
