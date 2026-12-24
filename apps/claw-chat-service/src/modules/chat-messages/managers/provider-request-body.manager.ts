import { type Logger } from '@nestjs/common';
import { SPEED_PATH_OPENAI_SERVICE_TIER } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import { ANTHROPIC_PROVIDER } from '../../../common/constants';
import type {
  CloudProviderRequestBody,
  OpenAiChatRequest,
  ThreadSettings,
} from '../types/execution.types';
import { resolveToolChoicePayload } from '../utilities/provider-tool-dialect.utility';
import { effortLevelForRequest, speedTierForRequest } from '../utilities/provider-effort.utility';
import {
  buildOpenAiToolTurnMessages,
  toOpenAiToolSpecs,
} from '../utilities/provider-tool-translation.utility';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { ProviderToolDialect } from '../../../common/enums';
import {
  modelRequiresMaxCompletionTokens,
  openAiEffortField,
} from '../utilities/openai-request-shape.utility';
import { isOpenAiResponsesModel } from '../utilities/openai-responses-route.utility';
import { type GeminiFilesApiManager } from './gemini-files-api.manager';
import {
  FAST_PATH_RESPONSE_CONSTRAINT,
  HARD_MAX_OUTPUT_TOKENS,
} from '../constants/execution-fast-path.constants';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import { type SamplingParameterSupportManager } from './sampling-parameter-support.manager';
import { type NativeToolCatalogManager } from './native-tool-catalog.manager';
import { extractUserPrompt } from '../utilities/execution-options.utility';
import {
  hasNativeToolCatalog,
  resolveToolChoiceMode,
  usesAnthropicNativeTransport,
  usesGeminiNativeBody,
} from '../utilities/provider-request-shape.utility';
import { estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import { ProviderRequestParamsManager } from './provider-request-params.manager';
import { AnthropicRequestBodyManager } from './anthropic-request-body.manager';
import { GeminiRequestBodyManager } from './gemini-request-body.manager';
import { OllamaRequestBodyManager } from './ollama-request-body.manager';

/**
 * The request body of a provider call. Builds the OpenAI-compatible shape itself and
 * picks the Anthropic, Gemini or Ollama builder when a call needs that shape.
 */
export class ProviderRequestBodyManager {
  readonly params: ProviderRequestParamsManager;
  readonly anthropic: AnthropicRequestBodyManager;
  readonly ollama: OllamaRequestBodyManager;
  private readonly gemini: GeminiRequestBodyManager;

  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly toolCatalogs: NativeToolCatalogManager,
    samplingSupport: SamplingParameterSupportManager,
    geminiFilesApiManager: GeminiFilesApiManager,
  ) {
    this.params = new ProviderRequestParamsManager(logger, samplingSupport);
    this.anthropic = new AnthropicRequestBodyManager(
      logger,
      contextAssembly,
      toolCatalogs,
      this.params,
    );
    this.ollama = new OllamaRequestBodyManager(logger, contextAssembly, toolCatalogs, this.params);
    this.gemini = new GeminiRequestBodyManager(
      logger,
      contextAssembly,
      geminiFilesApiManager,
      this.params,
    );
  }

  // Slice D — request-body dispatcher used by callCloudProvider. Picks the
  // native Anthropic / Gemini shape when the corresponding feature flag is on
  // and the provider matches; otherwise falls through to the OpenAI-compat
  // shape (which Gemini and OpenAI both accept) or the native Ollama shape
  // for the Cloud Ollama connector.
  async buildCloudProviderRequestBody(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    apiKey: string;
    threadSettings: ThreadSettings | undefined;
    executionOptions: ExecutionOptions | undefined;
    isOllamaConnector: boolean;
    abortSignal?: AbortSignal;
  }): Promise<CloudProviderRequestBody> {
    const config = AppConfig.get();
    const { provider, model, context, apiKey, threadSettings, executionOptions } = args;
    if (args.isOllamaConnector) {
      return this.ollama.buildOllamaChatRequestBody(
        model,
        context,
        threadSettings,
        executionOptions,
      );
    }
    const carriesTools = hasNativeToolCatalog(executionOptions);
    if (usesAnthropicNativeTransport(provider, executionOptions)) {
      // F093: the real Messages API, with prompt-cache breakpoints. Only reached
      // for a model an administrator switched caching on for, after the chokepoint
      // sized the PAYG hold for the cache-write premium.
      return this.anthropic.buildAnthropicMessagesRequestBody(
        model,
        context,
        threadSettings,
        executionOptions,
        false,
        true,
      );
    }
    if (provider === ANTHROPIC_PROVIDER && config.ENABLE_ANTHROPIC_NATIVE_PDF) {
      if (carriesTools) {
        // The Anthropic-native branch posts a Messages-shaped body to
        // `/chat/completions` and parses the reply with parseCloudResponse
        // (OpenAI shape). Attaching Anthropic-shaped tools here would produce
        // `tool_use` blocks that this parser cannot read, so the run would
        // look like a silent no-op. Leaving tools off is the truthful outcome:
        // the drift guard then reports a degraded lane instead of a fake one.
        // The ANTHROPIC dialect is fully implemented and tested in
        // provider-tool-translation.utility.ts, ready for a real Messages-API
        // transport. Note that with ENABLE_ANTHROPIC_NATIVE_PDF off (the
        // default) Anthropic falls through to the OpenAI branch below and DOES
        // get native tools.
        this.logger.warn(
          `buildCloudProviderRequestBody: native tools suppressed for ${provider} — the ENABLE_ANTHROPIC_NATIVE_PDF body shape has no matching tool-call parser`,
        );
      }
      return this.anthropic.buildAnthropicMessagesRequestBody(
        model,
        context,
        threadSettings,
        executionOptions,
        false,
        false,
      );
    }
    // Gemini's native generateContent shape uses an OpenAPI subset that rejects
    // `additionalProperties` and `maxLength` — which every Runtime V2
    // inputSchema carries. When tools are in play we must take the
    // OpenAI-compatible branch instead, which accepts the schemas verbatim.
    return usesGeminiNativeBody(provider, context, executionOptions)
      ? this.gemini.buildGeminiNativeRequestBody(
          model,
          context,
          apiKey,
          threadSettings,
          executionOptions,
          args.abortSignal,
          executionOptions?.geminiServerTools,
        )
      : this.buildChatRequestBody(provider, model, context, threadSettings, executionOptions);
  }

  buildChatRequestBody(
    provider: string,
    model: string,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): OpenAiChatRequest {
    this.logger.debug(`buildChatRequestBody: building request for model=${model}`);
    const messages = this.contextAssembly.buildChatMessages(context);
    const requestMessages =
      executionOptions?.applyShortResponseConstraint === true
        ? [
            {
              role: 'system',
              content: FAST_PATH_RESPONSE_CONSTRAINT,
            },
            ...messages,
          ]
        : messages;
    this.logger.debug(`buildChatRequestBody: built ${String(messages.length)} chat messages`);
    // This builder always emits the OpenAI-compatible shape, so the tool
    // dialect here is unconditionally OPENAI — including for Anthropic models
    // routed through their OpenAI-compatibility surface.
    const toolCatalog = this.toolCatalogs.resolveNativeToolCatalog(
      provider,
      ProviderToolDialect.OPENAI,
      executionOptions,
      model,
    );
    const requestBody: OpenAiChatRequest = {
      model,
      messages: [
        ...requestMessages,
        ...buildOpenAiToolTurnMessages(
          context.toolTurns ?? [],
          provider,
          isOpenAiResponsesModel(provider, model),
        ),
      ],
      stream: false,
    };

    if (toolCatalog) {
      const choice = resolveToolChoicePayload(
        resolveToolChoiceMode(executionOptions),
        ProviderToolDialect.OPENAI,
      );
      requestBody.tools = toOpenAiToolSpecs(toolCatalog.specs);
      requestBody.tool_choice = choice.openAi;
      this.logger.debug(
        `buildChatRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes) toolChoice=${String(choice.openAi)}`,
      );
    }

    const openAiEffort = effortLevelForRequest(
      this.params.resolveEffortForDialect(executionOptions, ProviderToolDialect.OPENAI),
    );
    if (openAiEffort !== undefined) {
      Object.assign(requestBody, openAiEffortField(provider, openAiEffort));
    }

    const speedTier = speedTierForRequest(
      this.params.resolveSpeedForLane(executionOptions, SPEED_PATH_OPENAI_SERVICE_TIER),
    );
    if (speedTier !== undefined) {
      requestBody.service_tier = speedTier;
    }

    const temperature = this.params.resolveTemperature(
      model,
      threadSettings,
      'buildChatRequestBody',
    );
    if (temperature !== undefined) {
      requestBody.temperature = temperature;
    }

    this.applyOutputCap(requestBody, model, threadSettings, executionOptions);

    return requestBody;
  }

  // The output cap, written to whichever field this model actually accepts.
  //
  // Exactly one of the two is ever set: OpenAI's reasoning families reject
  // `max_tokens` outright, and every older model — plus the other providers
  // served by this same OpenAI-compatible builder — does not know the new name.
  private applyOutputCap(
    requestBody: OpenAiChatRequest,
    model: string,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): void {
    const cap =
      executionOptions?.maxOutputTokens ??
      (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
        ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
        : undefined);
    if (cap === undefined) {
      return;
    }
    this.setOutputCap(requestBody, model, cap, 'buildChatRequestBody');
  }

  // Writes the cap to the one field this model accepts. Every path that caps
  // output must go through here: setting `max_tokens` directly is how a default
  // silently reintroduced the rejected field after the builder had dropped it.
  private setOutputCap(
    requestBody: OpenAiChatRequest,
    model: string,
    cap: number,
    caller: string,
  ): void {
    if (modelRequiresMaxCompletionTokens(model)) {
      this.logger.debug(`${caller}: applying max_completion_tokens=${String(cap)}`);
      requestBody.max_completion_tokens = cap;
      return;
    }
    this.logger.debug(`${caller}: applying max_tokens=${String(cap)}`);
    requestBody.max_tokens = cap;
  }

  buildStreamingChatBody(
    provider: string,
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): OpenAiChatRequest {
    const body = this.buildChatRequestBody(
      provider,
      model,
      context,
      threadSettings,
      executionOptions,
    );
    // Bug-hunt 2026-05-31, Fix 3 — when neither the caller nor the thread
    // pinned a max_tokens, compute a safe default from the resident
    // ctx size minus the prompt estimate minus a safety margin. This
    // bounds runaway generation AND lets `finish_reason: 'length'`
    // signal "we hit OUR cap" rather than "we hit the runtime's
    // ctx ceiling" (which is silent and mid-sentence).
    //
    // Bug-hunt 2026-05-31, Fix 4 — the ctx baseline is now provider-aware
    // (local-ollama → 4_096, all others → 32_768) so CPU local-ollama
    // models don't time out trying to produce ~31_500 tokens.
    // `??=` on max_tokens alone put the rejected field back on models whose cap
    // had just been written to max_completion_tokens — so the check is "is any
    // cap set", not "is max_tokens set".
    if (body.max_tokens === undefined && body.max_completion_tokens === undefined) {
      this.setOutputCap(
        body,
        model,
        computeDefaultMaxTokensForProvider(
          provider,
          estimatePromptTokens(this.contextAssembly, context),
        ),
        'buildStreamingChatBody',
      );
    }
    if (body.tools !== undefined) {
      this.logger.debug(
        `buildStreamingChatBody: streaming with ${String(body.tools.length)} native tool(s) — ProviderStreamReader merges tool_call deltas by index`,
      );
    }
    return {
      ...body,
      stream: true,
      stream_options: { include_usage: true },
    };
  }

  // Feature 2 — best-effort prompt text used ONLY to estimate prompt tokens
  // when the provider omits native usage. Reuses the same prompt assembly the
  // request used so the estimate tracks the real input size. Never throws; on
  // any failure it falls back to the last user message so a missing estimate
  // never blocks a response.
  buildPromptTextForEstimate(context: AssembledContext): string {
    try {
      return this.contextAssembly.buildPromptString(context);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`buildPromptTextForEstimate: falling back to user prompt — ${msg}`);
      return extractUserPrompt(context);
    }
  }
}
