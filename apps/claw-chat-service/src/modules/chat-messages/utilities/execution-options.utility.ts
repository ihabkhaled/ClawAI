import { latestUserTurnText } from './quoted-turn.utility';
import {
  FILE_GENERATION_PROVIDER,
  IMAGE_PROVIDER_PREFIX,
  VIDEO_PROVIDER_PREFIX,
} from '../../../common/constants';
import type { MessageRoutedData, ThreadSettings } from '../types/execution.types';
import type { ExecutionMetadata } from '../types/execution-outcome.types';
import type { AssembledContext } from '../types/context.types';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  FAST_PATH_COMPLEXITY_PATTERN,
  FAST_PATH_CONTEXT_MAX_CITATIONS,
  FAST_PATH_MAX_NEWLINES,
  FAST_PATH_MAX_OUTPUT_TOKENS,
  FAST_PATH_MAX_PROMPT_CHARS,
  FAST_PATH_MAX_PROMPT_WORDS,
  FAST_PATH_MIN_RESPONSE_CHARS,
  FAST_PATH_OPERATIONAL_PREFIX_PATTERN,
  FAST_PATH_RESPONSE_CONSTRAINT,
  FAST_PATH_TARGET_LATENCY_MS,
  HARD_MAX_OUTPUT_TOKENS,
  MIN_OUTPUT_TOKENS,
  STANDARD_TARGET_LATENCY_MS,
} from '../constants/execution-fast-path.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import { hasPluginRefs } from './plugin-refs.utility';
import { fileWriterOptionsFor } from './file-writer.utility';

// The execution options of one turn: fast path, output ceiling and the context they imply.

export function resolveExecutionOptions(
  payload: MessageRoutedData,
  userPrompt: string,
  threadSettings?: ThreadSettings,
  crawlRetrieval?: CrawlRetrievalContext,
  grounded = false,
): ExecutionOptions {
  // A turn carrying crawled pages, search results or attached files is never
  // a fast path: that path trims context to 1k tokens and caps the answer at
  // 512, which threw away the evidence the user asked about.
  const fastPathEnabled = !grounded && shouldUseFastPath(payload, userPrompt);
  return {
    fastPathEnabled,
    maxOutputTokens: resolveMaxOutputTokens(
      payload.routingMode,
      threadSettings,
      fastPathEnabled,
      payload.selectedModel,
    ),
    applyShortResponseConstraint: fastPathEnabled,
    // The normal chat answer may carry the provider's own tools; the chokepoint decides (VendorToolsManager).
    vendorToolsOffer: true,
    ...(crawlRetrieval === undefined ? {} : { crawlRetrieval }),
    ...(payload.selectedProvider === FILE_GENERATION_PROVIDER
      ? { fileWriters: fileWriterOptionsFor(payload) }
      : {}),
  };
}

export function shouldUseFastPath(payload: MessageRoutedData, userPrompt: string): boolean {
  if (payload.routingMode !== 'AUTO') {
    return false;
  }
  if (payload.judgeEnabled === true) {
    return false;
  }
  if (payload.selectedProvider === FILE_GENERATION_PROVIDER) {
    return false;
  }
  if (
    payload.selectedProvider.startsWith(IMAGE_PROVIDER_PREFIX) ||
    payload.selectedProvider.startsWith(VIDEO_PROVIDER_PREFIX)
  ) {
    return false;
  }

  const normalizedPrompt = userPrompt.trim();
  if (!normalizedPrompt) {
    return false;
  }
  if (normalizedPrompt.length > FAST_PATH_MAX_PROMPT_CHARS) {
    return false;
  }

  const newlineCount = (normalizedPrompt.match(/\n/g) ?? []).length;
  if (newlineCount > FAST_PATH_MAX_NEWLINES) {
    return false;
  }

  const wordCount = normalizedPrompt.split(/\s+/).filter(Boolean).length;
  if (wordCount > FAST_PATH_MAX_PROMPT_WORDS) {
    return false;
  }

  return FAST_PATH_COMPLEXITY_PATTERN.test(normalizedPrompt)
    ? false
    : FAST_PATH_OPERATIONAL_PREFIX_PATTERN.test(normalizedPrompt.toLowerCase()) ||
        normalizedPrompt.length <= 80;
}

export function resolveMaxOutputTokens(
  routingMode: string,
  threadSettings: ThreadSettings | undefined,
  fastPathEnabled: boolean,
  model: string,
): number | undefined {
  // Explicit user setting wins, capped at the HARD ceiling so a typo
  // in the UI can't ask the provider for 10M tokens.
  if (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined) {
    const bounded = Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS);
    return Math.max(MIN_OUTPUT_TOKENS, bounded);
  }
  // AUTO + fast-path: keep small responses fast for trivial prompts.
  // Default behavior: return `undefined` so we do NOT send a
  // max_tokens / num_predict to the provider. The model picks its
  // own stop token and produces a complete answer. Previously we
  // were always capping to DEFAULT_MAX_OUTPUT_TOKENS / AUTO_MAX
  // which truncated substantive answers mid-word (visible in
  // parallel-compare where every model returned exactly 112 tokens).
  return (routingMode === 'AUTO' || model === 'AUTO') && fastPathEnabled
    ? FAST_PATH_MAX_OUTPUT_TOKENS
    : undefined;
}

export function hasGroundingMaterial(context: AssembledContext): boolean {
  // An @mentioned plugin is grounding too: the AUTO fast path trims the context and caps the
  // answer, which would drop the tool instructions and leave the model saying the tool is gone.
  return (
    context.researchEvidence.length > 0 ||
    context.researchRequested ||
    context.fileContents.length > 0 ||
    hasPluginRefs(context)
  );
}

export function shouldEscalateFastPathResponse(content: string): boolean {
  const trimmed = content.trim();
  if (trimmed.length < FAST_PATH_MIN_RESPONSE_CHARS) {
    return true;
  }
  const weakPattern = /(i('?| )don'?t know|not sure|unable to|cannot help|unknown)/i;
  return weakPattern.test(trimmed);
}

export function buildExecutionContext(
  context: AssembledContext,
  fastPathEnabled: boolean,
): AssembledContext {
  if (!fastPathEnabled) {
    return context;
  }

  // The fast path trims workspace citations only, never conversation and never memory: it used to keep TWO
  // memories, so a short "what is the secret I told you?" could not see the secret (owner report 2026-11-28).
  //
  // It used to also do `threadMessages.slice(-6)` and clamp the prompt to
  // 1024 tokens. That inverted the need: a short prompt like "what did we
  // decide about the database?" is exactly the prompt that depends on a long
  // history, and it was the prompt most likely to qualify for the fast path
  // (short, no newlines, no complexity keyword). Conversation is already
  // bounded by the composer's token budget, so there is nothing left here
  // for a message-count rule to protect. Output length is still capped —
  // that is what actually buys the latency. ADR-086.
  return {
    ...context,
    workspaceCitations: context.workspaceCitations.slice(0, FAST_PATH_CONTEXT_MAX_CITATIONS),
  };
}

export function applyShortResponseConstraint(prompt: string): string {
  return `${prompt}\n\n${FAST_PATH_RESPONSE_CONSTRAINT}`;
}

export function buildExecutionMetadata(
  executionOptions: ExecutionOptions,
  fastPathEscalated: boolean,
): ExecutionMetadata {
  let executionPath: ExecutionMetadata['executionPath'] = 'standard';
  if (fastPathEscalated) {
    executionPath = 'fast_escalated';
  } else if (executionOptions.fastPathEnabled) {
    executionPath = 'fast';
  }
  return {
    fastPathUsed: executionOptions.fastPathEnabled,
    fastPathEscalated,
    executionPath,
    targetLatencyMs: executionOptions.fastPathEnabled
      ? FAST_PATH_TARGET_LATENCY_MS
      : STANDARD_TARGET_LATENCY_MS,
  };
}

export function buildFileGenerationExecutionOptions(
  threadSettings?: ThreadSettings,
): ExecutionOptions {
  const requestedMaxTokens = threadSettings?.maxTokens;
  const boundedRequestedMaxTokens =
    requestedMaxTokens !== null && requestedMaxTokens !== undefined
      ? Math.min(requestedMaxTokens, HARD_MAX_OUTPUT_TOKENS)
      : HARD_MAX_OUTPUT_TOKENS;

  return {
    fastPathEnabled: false,
    maxOutputTokens: Math.max(DEFAULT_MAX_OUTPUT_TOKENS, boundedRequestedMaxTokens),
    applyShortResponseConstraint: false,
  };
}

export function extractUserPrompt(context: AssembledContext): string {
  return latestUserTurnText(context.threadMessages) ?? '';
}
