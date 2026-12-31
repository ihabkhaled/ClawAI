import { Logger } from '@nestjs/common';
import type { TokenUsage, TokenUsageSource } from '@claw/shared-types';
import {
  extractAnthropicUsage,
  extractGeminiUsage,
  extractOllamaUsage,
  extractOpenAiCompatibleUsage,
  readNestedCount,
  unreportedOutputTokens,
} from '@claw/shared-utilities';
import { OLLAMA_PROVIDER } from '../../../common/constants';
import { ProviderToolDialect } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { OPENAI_TOOL_CALLS_FINISH_REASON } from '../constants/provider-tool.constants';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { AnthropicMessagesResponse } from '../types/anthropic-message-shape.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type {
  LlmResponse,
  OllamaChatResponse,
  OllamaGenerateResponse,
  OpenAiChatResponse,
} from '../types/execution.types';
import type { GeminiGenerateContentResponse, GeminiToolEvidence } from '../types/gemini.types';
import type { VendorServerToolUsage } from '../types/vendor-server-tools.types';
import { VENDOR_TOOL_SOURCES_STORE_MAX } from '../../vendor-tools/constants/vendor-tool.constants';
import { extractGeminiToolEvidence } from '../utilities/gemini-server-tools.utility';
import { parseServerToolUsage } from '../utilities/vendor-server-tools.utility';
import {
  isCutToolCall,
  readAnthropicMessageContent,
} from '../utilities/anthropic-messages-response.utility';
import {
  collectAnthropicVendorSources,
  readAnthropicVendorToolUnits,
} from '../utilities/anthropic-vendor-tools.utility';
import { audioUsageOf } from '../utilities/audio-usage.utility';
import { splitOllamaMessageReasoning } from '../utilities/buffered-reasoning.utility';
import { withHiddenThinkingBilled } from '../utilities/hidden-thinking-usage.utility';
import { classifyModelTurn, isUnansweredTurn } from '../utilities/model-turn.utility';
import type { NativeToolCatalogManager } from './native-tool-catalog.manager';

/** Turns each provider's buffered reply into one LlmResponse, and refuses an empty one. */
export class ProviderReplyManager {
  private readonly logger = new Logger(ProviderReplyManager.name);

  constructor(private readonly toolCatalogs: NativeToolCatalogManager) {}

  buildOllamaResponse(
    data: OllamaGenerateResponse,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
  ): LlmResponse {
    const latencyMs = Date.now() - startTime;
    const thinkingLength = data.thinking?.length ?? 0;
    this.logger.debug(
      `callOllama: response received — done=${String(data.done)} responseLen=${String(data.response.length)}`,
    );
    if (isUnansweredTurn(classifyModelTurn({ content: data.response }))) {
      this.logger.warn(
        `callOllama: model=${data.model} returned no visible answer (thinkingLen=${String(thinkingLength)})`,
      );
      throw new BusinessException(
        'Local model returned no visible answer',
        'OLLAMA_EMPTY_RESPONSE',
      );
    }
    // Feature 2 — native Ollama generate reports promptEvalCount / evalCount;
    // estimate the missing side from text when either is absent.
    const usage = extractOllamaUsage(data, { promptText, completionText: data.response });
    this.logger.log(
      `callOllama: completed model=${data.model} latencyMs=${String(latencyMs)} inputTokens=${String(usage.promptTokens)} outputTokens=${String(usage.completionTokens)} tokenSource=${usage.source}`,
    );
    return {
      content: data.response,
      provider: OLLAMA_PROVIDER,
      model: data.model,
      ...this.buildTokenUsageFields(usage),
      latencyMs,
      // Propagate the truthful done_reason ("length", "stop", "tool_calls", …)
      // from Ollama when present so the truncation signal survives — the
      // previous boolean fallback (`done ? 'stop' : 'incomplete'`) was
      // throwing away `done_reason: 'length'` and hiding mid-sentence
      // ctx-size exhaustion. Bug-hunt 2026-05-31, Fix 2.
      finishReason: data.done_reason ?? (data.done ? 'stop' : 'incomplete'),
      usedFallback,
    };
  }

  // Buffered Messages API response -> LlmResponse. Usage goes through the shared
  // extractAnthropicUsage, which reassembles the prompt total (input_tokens
  // EXCLUDES both cache counters) and carries the cache WRITE separately.
  parseAnthropicMessagesResponse(
    data: AnthropicMessagesResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    const message = readAnthropicMessageContent(data);
    if (!message.hasContent) {
      this.logger.error(`parseAnthropicMessagesResponse: ${provider} returned no content`);
      throw new BusinessException(
        `Cloud provider ${provider} returned no content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }
    const usage = extractAnthropicUsage(data, { promptText, completionText: message.text });
    this.logger.debug(
      `parseAnthropicMessagesResponse: inputTokens=${String(usage.promptTokens)} cacheRead=${String(usage.cachedPromptTokens)} cacheWrite=${String(usage.cacheCreationPromptTokens ?? 0)} outputTokens=${String(usage.completionTokens)}`,
    );
    // A call the output limit cut arrives with an empty or partial input, so it is not read at all: it must never run.
    const toolCallCut = isCutToolCall(data.content, message.finishReason);
    // The content blocks go through as they came: normalizeToolCalls keeps the
    // `tool_use` ones and reverse-maps them onto Runtime tool identity.
    const toolCalls = toolCallCut
      ? []
      : this.toolCatalogs.extractNativeToolCalls(
          data.content,
          provider,
          ProviderToolDialect.ANTHROPIC,
          executionOptions,
        );
    // Units are read whatever the policy says: what the vendor ran is what the vendor bills.
    const vendorToolUnits = readAnthropicVendorToolUnits(data);
    const vendorToolSources = collectAnthropicVendorSources(
      data.content,
      executionOptions?.anthropicVendorTools?.maxSources ?? 0,
    );
    return {
      content: message.text,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs: Date.now() - startTime,
      finishReason: message.finishReason,
      usedFallback,
      ...(vendorToolUnits === undefined ? {} : { vendorToolUnits }),
      ...(vendorToolSources.length > 0 ? { vendorToolSources } : {}),
      ...(message.reasoning.trim().length > 0 ? { reasoning: message.reasoning } : {}),
      ...(toolCallCut ? { toolCallCut } : {}),
      ...(toolCalls.length > 0
        ? { toolCalls, finishedForTools: message.finishReason === OPENAI_TOOL_CALLS_FINISH_REASON }
        : {}),
    };
  }

  parseGeminiResponse(
    data: GeminiGenerateContentResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    const firstCandidate = data.candidates?.at(0);
    const responseContent = (firstCandidate?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('');
    if (isUnansweredTurn(classifyModelTurn({ content: responseContent }))) {
      throw new BusinessException(
        `Cloud provider ${provider} returned no candidate content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }
    const usage = extractGeminiUsage(data, {
      promptText,
      completionText: responseContent,
    });
    const finishReason =
      firstCandidate?.finishReason === 'MAX_TOKENS'
        ? 'length'
        : firstCandidate?.finishReason?.toLowerCase();
    return {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs: Date.now() - startTime,
      finishReason,
      usedFallback,
      ...this.geminiToolEvidence(data, executionOptions),
    };
  }

  // What Gemini's own tools did, read only on a turn that sent them. Source text is data from the internet.
  private geminiToolEvidence(
    data: GeminiGenerateContentResponse,
    executionOptions: ExecutionOptions | undefined,
  ): { vendorToolEvidence?: GeminiToolEvidence } {
    if (executionOptions?.geminiServerTools === undefined) {
      return {};
    }
    const evidence = extractGeminiToolEvidence(
      data,
      executionOptions.vendorToolsPlan?.maxSources ?? VENDOR_TOOL_SOURCES_STORE_MAX,
    );
    return evidence.searchQueries + evidence.urlRetrievals + evidence.codeRuns > 0 ||
      evidence.sources.length > 0
      ? { vendorToolEvidence: evidence }
      : {};
  }

  parseCloudResponse(
    data: OpenAiChatResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    this.logger.debug(`parseCloudResponse: parsing response from ${provider}/${model}`);
    const latencyMs = Date.now() - startTime;
    const firstChoice = data.choices[0];

    const message = firstChoice?.message;

    if (!firstChoice || !message) {
      this.logger.error(
        `parseCloudResponse: ${provider} returned no message, finishReason=${firstChoice?.finish_reason ?? 'no choice'}`,
      );
      throw new BusinessException(
        `Cloud provider ${provider} returned no message`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }

    this.logger.debug(
      `parseCloudResponse: finishReason=${firstChoice.finish_reason} choiceCount=${String(data.choices.length)}`,
    );
    const responseContent = typeof message.content === 'string' ? message.content : '';
    // Feature 2 — fill any missing native usage from a CHAR_DIV_4 estimate so
    // every cloud / llama.cpp call yields a complete, tagged TokenUsage. The
    // extractor prefers native counts and only estimates the missing side.
    const usage = extractOpenAiCompatibleUsage(data, {
      promptText,
      completionText: responseContent,
    });
    this.logger.debug(
      `parseCloudResponse: responseContentLen=${String(responseContent.length)} inputTokens=${String(usage.promptTokens)} outputTokens=${String(usage.completionTokens)} tokenSource=${usage.source}`,
    );

    const toolCalls = this.toolCatalogs.extractNativeToolCalls(
      message.tool_calls,
      provider,
      ProviderToolDialect.OPENAI,
      executionOptions,
    );

    const hidden = unreportedOutputTokens(data);
    const reply: LlmResponse = {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      ...(hidden === 0 ? {} : { unreportedOutputTokens: hidden }),
      latencyMs,
      finishReason: firstChoice.finish_reason,
      usedFallback,
      ...this.vendorToolUsageOf(data, executionOptions),
      ...(toolCalls.length > 0
        ? {
            toolCalls,
            finishedForTools: firstChoice.finish_reason === OPENAI_TOOL_CALLS_FINISH_REASON,
          }
        : {}),
    };
    // Thinking that led to no answer stays apart: it is the platform's cost, not the user's (ADR-250).
    return isUnansweredTurn(classifyModelTurn({ content: responseContent, toolCalls }))
      ? reply
      : withHiddenThinkingBilled(
          reply,
          readNestedCount(data.usage, 'completion_tokens_details', 'reasoning_tokens'),
        );
  }

  // OpenAI's and xAI's own tools: the Responses translation puts their calls and cited pages on the reply.
  private vendorToolUsageOf(
    data: OpenAiChatResponse,
    executionOptions: ExecutionOptions | undefined,
  ): { vendorToolUsage?: VendorServerToolUsage } {
    const usage = parseServerToolUsage(Reflect.get(data, 'server_tool_usage'));
    if (usage === undefined) {
      return {};
    }
    const maxSources =
      executionOptions?.vendorToolsPlan?.maxSources ?? VENDOR_TOOL_SOURCES_STORE_MAX;
    return { vendorToolUsage: { ...usage, sources: usage.sources.slice(0, maxSources) } };
  }

  parseOllamaChatResponse(
    data: OllamaChatResponse,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText?: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    const latencyMs = Date.now() - startTime;
    // Reasoning never rides in the answer. It arrives two ways: Ollama's
    // `message.thinking` field, and inline — including GLM's bare `</think>`
    // with no opening tag (prod 2026-09-25, glm-5.3), which the stream
    // scanner cannot see. Both go to `reasoning`, the "Model reasoning" panel.
    const { content: responseContent, reasoning } = splitOllamaMessageReasoning(data.message);
    const toolCalls = this.toolCatalogs.extractNativeToolCalls(
      data.message?.tool_calls,
      provider,
      ProviderToolDialect.OLLAMA,
      executionOptions,
    );

    // A native tool-call turn legitimately carries EMPTY content — the model
    // is asking for a tool, not answering. Treating that as an empty response
    // is what produced the terminal "Cloud provider OLLAMA returned no message
    // content" failure, so the emptiness check must consider tool calls too.
    const turn = classifyModelTurn({ content: responseContent, reasoning, toolCalls });
    if (isUnansweredTurn(turn)) {
      // Bounded shape only — never the text itself. A reasoning model that
      // spends the turn thinking and answers nothing is a different fault from
      // a provider that returned an empty envelope, and the two were
      // indistinguishable in the logs.
      const thinkingLength = reasoning.length;
      // promptEvalCount separates the two ways this can happen, which read
      // identically without it: a positive count means the provider did read
      // our prompt and the model chose to say nothing, while zero alongside
      // doneReason=load means it never evaluated a prompt at all — the request
      // reached it as a bare model load.
      this.logger.warn(
        `callCloudProvider: ${provider}/${model} returned no content ` +
          `(thinkingChars=${String(thinkingLength)} doneReason=${data.done_reason ?? 'none'} ` +
          `evalCount=${String(data.eval_count ?? 0)} ` +
          `promptEvalCount=${String(data.prompt_eval_count ?? 0)})`,
      );
      throw new BusinessException(
        turn.kind === ModelTurnKind.REASONING_ONLY
          ? `Model ${model} reasoned but produced no answer. Retry, or choose a model that returns a direct answer.`
          : `Cloud provider ${provider} returned no message content`,
        'CLOUD_PROVIDER_EMPTY_RESPONSE',
      );
    }

    // Feature 2 — native Ollama chat reports prompt_eval_count / eval_count;
    // estimate the missing side from text when either is absent.
    const usage = extractOllamaUsage(data, {
      promptText,
      completionText: `${responseContent}${reasoning}`,
    });

    return {
      content: responseContent,
      provider,
      model,
      ...this.buildTokenUsageFields(usage),
      latencyMs,
      finishReason: data.done_reason ?? (data.done ? 'stop' : undefined),
      usedFallback,
      ...(reasoning.length > 0 ? { reasoning } : {}),
      ...(toolCalls.length > 0 ? { toolCalls, finishedForTools: true } : {}),
    };
  }

  // Feature 2 — maps a shared TokenUsage onto the LlmResponse token fields.
  // Never throws; always yields complete input/output counts plus the
  // estimated flag and NATIVE/ESTIMATED/MIXED source tag.
  buildTokenUsageFields(usage: TokenUsage): {
    inputTokens: number;
    outputTokens: number;
    cachedPromptTokens: number;
    cacheCreationPromptTokens?: number;
    audioPromptTokens?: number;
    cachedAudioPromptTokens?: number;
    reasoningTokens: number;
    tokenEstimated: boolean;
    tokenSource: TokenUsageSource;
  } {
    return {
      inputTokens: usage.promptTokens,
      outputTokens: usage.completionTokens,
      // Carried onto every buffered response so the PAYG finalize reconciles on
      // the real price split rather than at the full input rate with zero
      // reasoning. The shared extractors already clamp each sub-count to the
      // side it belongs to, so these can never exceed their parent.
      cachedPromptTokens: usage.cachedPromptTokens,
      // F093: omitted unless positive, so every non-Anthropic response keeps its shape.
      ...(usage.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: usage.cacheCreationPromptTokens }),
      ...audioUsageOf(usage),
      reasoningTokens: usage.reasoningTokens,
      tokenEstimated: usage.estimated,
      tokenSource: usage.source,
    };
  }
}
