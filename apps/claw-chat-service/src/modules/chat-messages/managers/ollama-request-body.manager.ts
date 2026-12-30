import { type Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import { OLLAMA_CONNECTOR_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants';
import type {
  OllamaChatRequest,
  OllamaGenerateRequest,
  ThreadSettings,
} from '../types/execution.types';
import { resolveToolChoicePayload } from '../utilities/provider-tool-dialect.utility';
import { effortFlagForRequest, effortLevelForRequest } from '../utilities/provider-effort.utility';
import {
  buildOllamaToolTurnMessages,
  toOpenAiToolSpecs,
} from '../utilities/provider-tool-translation.utility';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { nativeImageContents } from '../utilities/attachment-delivery.utility';
import { ProviderToolDialect } from '../../../common/enums';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { transformOpenAiMessagesToOllama } from '../utilities/ollama-message-shape.utility';
import { HARD_MAX_OUTPUT_TOKENS } from '../constants/execution-fast-path.constants';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import { type NativeToolCatalogManager } from './native-tool-catalog.manager';
import {
  applyShortResponseConstraint,
  resolveMaxOutputTokens,
} from '../utilities/execution-options.utility';
import { normalizeCloudOllamaModel } from '../utilities/ollama-connector-url.utility';
import { resolveToolChoiceMode } from '../utilities/provider-request-shape.utility';
import { type ProviderRequestParamsManager } from './provider-request-params.manager';

/** Ollama bodies: native `/chat` (cloud and local tool turns) and local `/generate`. */
export class OllamaRequestBodyManager {
  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly toolCatalogs: NativeToolCatalogManager,
    private readonly params: ProviderRequestParamsManager,
  ) {}

  buildOllamaChatRequestBody(
    model: string,
    context: AssembledContext,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): OllamaChatRequest {
    const openAiMessages = this.contextAssembly.buildChatMessages(context);
    const shape = transformOpenAiMessagesToOllama(openAiMessages);
    if (shape.imageCount > 0) {
      this.logger.debug(
        `buildOllamaChatRequestBody: transformed ${String(shape.imageCount)} image part(s) to native Ollama images[] for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildOllamaChatRequestBody: dropped image (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const requestBody: OllamaChatRequest = {
      model: normalizeCloudOllamaModel(model),
      messages: [...shape.messages, ...buildOllamaToolTurnMessages(context.toolTurns ?? [])],
      stream: false,
    };

    const ollamaTemperature = this.params.resolveTemperature(
      model,
      threadSettings,
      'buildOllamaChatRequestBody',
    );
    if (ollamaTemperature !== undefined) {
      requestBody.options = {
        ...(requestBody.options ?? {}),
        temperature: ollamaTemperature,
      };
    }

    const explicitMaxOutputTokens =
      executionOptions?.maxOutputTokens ??
      (threadSettings?.maxTokens !== null && threadSettings?.maxTokens !== undefined
        ? Math.min(threadSettings.maxTokens, HARD_MAX_OUTPUT_TOKENS)
        : undefined);

    // Defensive default: when neither the user nor the thread settings supply a
    // cap, Ollama Cloud's server-side default for num_predict is ~256, which
    // truncates non-trivial answers (bug 2026-05-31: Ollama Cloud Connector
    // returning ~750 chars for long prompts). Compute a sensible ctx-aware
    // default so the model isn't capped by the server side default.
    //
    // Bug-hunt 2026-05-31, Fix 4 — this builder is only invoked for the
    // Ollama *Cloud* connector (isOllamaConnector path), so we use the
    // OLLAMA_CONNECTOR_PROVIDER baseline (32_768) here. The local-Ollama
    // path goes through buildOllamaRequest, not this method.
    const promptTokensEstimate = estimateTokensFromText(
      shape.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n'),
    );
    const numPredict =
      explicitMaxOutputTokens ??
      Math.min(
        computeDefaultMaxTokensForProvider(OLLAMA_CONNECTOR_PROVIDER, promptTokensEstimate),
        HARD_MAX_OUTPUT_TOKENS,
      );

    requestBody.options = {
      ...(requestBody.options ?? {}),
      num_predict: numPredict,
    };

    // Native Ollama tool descriptors. The model decides whether to call them;
    // non-agentic models ignore the field. This service is responsible for
    // executing the emitted tool_calls — for Runtime V2 that execution happens
    // client-side in the extension, across the SSE hop.
    //
    // Until now this comment promised an assignment that the code never made
    // (removed in 9c4106e2, comment left behind), which is why no model on
    // this lane has ever been offered a tool. The assignment below is that
    // promise, kept.
    //
    // Native Ollama `/api/chat` has no forced-tool-choice field, so
    // ToolChoiceMode.REQUIRED cannot be expressed here — resolveToolChoicePayload
    // reports that as `degraded` rather than silently pretending it applied.
    const toolCatalog = this.toolCatalogs.resolveNativeToolCatalog(
      OLLAMA_CONNECTOR_PROVIDER,
      ProviderToolDialect.OLLAMA,
      executionOptions,
    );
    if (toolCatalog) {
      const choice = resolveToolChoicePayload(
        resolveToolChoiceMode(executionOptions),
        ProviderToolDialect.OLLAMA,
      );
      requestBody.tools = toOpenAiToolSpecs(toolCatalog.specs);
      this.logger.debug(
        `buildOllamaChatRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes) toolChoiceDegraded=${String(choice.degraded)}`,
      );
    }

    requestBody.think = this.resolveOllamaThink(executionOptions);

    return requestBody;
  }

  // Native Ollama exposes reasoning as `think`. When the capability registry
  // has proven level values for this model the resolver returns a level
  // instead, and the level lane is not expressible here — so only the
  // boolean form is applied, and the resolver's own warning records that
  // intermediate levels are indistinguishable on this lane.
  //
  // Off unless the caller asked for reasoning, mirroring the local lane which
  // made the same choice for the same reason. Left to think by default a
  // reasoning model spends the entire turn in `thinking` and returns empty
  // `content`: kimi-k2.7-code answered with 148 tokens of reasoning,
  // done_reason "stop", and nothing to show the user, which surfaced as
  // CLOUD_PROVIDER_EMPTY_RESPONSE and killed the run.
  private resolveOllamaThink(executionOptions: ExecutionOptions | undefined): boolean | string {
    const ollamaEffort = this.params.resolveEffortForDialect(
      executionOptions,
      ProviderToolDialect.OLLAMA,
    );
    return effortLevelForRequest(ollamaEffort) ?? effortFlagForRequest(ollamaEffort) ?? false;
  }

  buildOllamaRequest(
    resolvedModel: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    originalModel: string,
  ): OllamaGenerateRequest {
    const config = AppConfig.get();
    this.logger.debug('callOllama: building prompt string from context');
    const prompt = this.contextAssembly.buildPromptString(context);
    const constrainedPrompt =
      executionOptions?.applyShortResponseConstraint === true
        ? applyShortResponseConstraint(prompt)
        : prompt;
    this.logger.debug(`callOllama: prompt built — length=${String(prompt.length)} chars`);
    // Only images this lane's model can see (ADR-120): a text-only local model
    // gets the OCR note in the prompt, never the bytes.
    const images = nativeImageContents(context);
    this.logger.debug(`callOllama: found ${String(images.length)} images for multimodal input`);
    const resolvedMaxOutputTokens =
      executionOptions?.maxOutputTokens ??
      resolveMaxOutputTokens('AUTO', threadSettings, false, originalModel);
    // Bug-hunt 2026-05-31, Fix 3 — local Ollama manages ctx internally,
    // but we still want to pass an explicit `num_predict` from our side
    // so the runtime cannot silently truncate at its own ceiling. When
    // neither the caller nor the thread pinned a cap, compute a safe
    // default from `ctxSize - promptTokensEstimate - SAFETY_MARGIN`.
    //
    // Bug-hunt 2026-05-31, Fix 4 — this is the local-Ollama path; we
    // explicitly use the OLLAMA_PROVIDER baseline (4_096) here so CPU
    // 14B/27B models don't time out trying to produce ~31_500 tokens
    // inside the 5-min HTTP timeout.
    const maxOutputTokens =
      resolvedMaxOutputTokens ??
      computeDefaultMaxTokensForProvider(OLLAMA_PROVIDER, estimateTokensFromText(prompt));
    return {
      model: resolvedModel,
      prompt: constrainedPrompt,
      stream: false,
      think: false,
      keep_alive: config.OLLAMA_KEEP_ALIVE,
      options: {
        temperature: threadSettings?.temperature ?? 0.2,
        num_predict: maxOutputTokens,
      },
      ...(images.length > 0 ? { images } : {}),
    };
  }
}
