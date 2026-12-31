import { type Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { OLLAMA_CONNECTOR_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants';
import type {
  CloudProviderRequestBody,
  LlmResponse,
  OllamaChatResponse,
  OllamaGenerateResponse,
  OpenAiChatRequest,
  OpenAiChatResponse,
  ThreadSettings,
} from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { OPENAI_RESPONSES_PATH } from '../constants/openai-responses.constants';
import { needsOpenAiResponsesApi } from '../utilities/openai-responses-route.utility';
import { toOpenAiResponsesRequest } from '../utilities/openai-responses-request.utility';
import { readOpenAiResponsesReply } from '../utilities/openai-responses-reasoning.utility';
import type { OpenAiResponsesRequest } from '../types/openai-responses-request.types';
import type { AnthropicMessagesResponse } from '../types/anthropic-message-shape.types';
import { buildAnthropicMessagesUrl } from '../utilities/anthropic-messages-response.utility';
import { withConnectorGatewayHeaders } from '../utilities/connector-gateway-headers.utility';
import type { GeminiGenerateContentResponse } from '../types/gemini.types';
import type { StreamContext } from '../types/stream-execution.types';
import { type LocalModelSelectionService } from '../services/local-model-selection.service';
import type { ExecutionOptions } from '../types/execution-options.types';
import { providerFailureCode } from '../utilities/runtime-v2-provider-failure.utility';
import {
  redactProviderText,
  toProviderHttpFailure,
} from '../utilities/provider-http-failure.utility';
import { type ProviderReplyManager } from './provider-reply.manager';
import {
  hasNativeToolCatalog,
  usesAnthropicNativeTransport,
  usesGeminiNativeBody,
} from '../utilities/provider-request-shape.utility';
import {
  cloudAuthHeaders,
  countCloudRequestMessages,
  resolveCloudProviderUrl,
} from '../utilities/cloud-provider-request.utility';
import { type ProviderRequestBodyManager } from './provider-request-body.manager';
import { ANSWER_PREVIEW_PROVIDERS } from '../constants/answer-preview.constants';
import { StreamedReplyShape } from '../enums/streamed-reply-shape.enum';
import type { StreamedReplyShapeSink } from '../types/answer-preview.types';
import { streamedProviderRequest } from '../utilities/streamed-provider-request.utility';
import { cloudStreamShape } from '../utilities/cloud-stream-shape.utility';
import type { CloudProviderReply } from '../types/cloud-provider-reply.types';
import type { ProviderDispatchMarker } from '../types/chat-execution-collaborators.types';
import { type ProviderConnectorConfigManager } from './provider-connector-config.manager';

/**
 * The buffered HTTP call of each text provider lane: local Ollama, llama.cpp and cloud.
 * It sends and parses only; holds, settlement and usage stay in `ChatExecutionManager`.
 */
export class ProviderTransportManager {
  constructor(
    private readonly logger: Logger,
    private readonly requestBodies: ProviderRequestBodyManager,
    private readonly providerReplies: ProviderReplyManager,
    private readonly connectorConfig: ProviderConnectorConfigManager,
    private readonly localModelSelection: LocalModelSelectionService | undefined,
    private readonly markProviderDispatch: ProviderDispatchMarker,
  ) {}

  async callOllama(
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
    // A timed-out Compare lane's signal (simulateOllamaStream); absent elsewhere.
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const resolvedModel = await this.resolveModel(model);
    this.logger.log(`callOllama: calling model=${resolvedModel}`);
    const config = AppConfig.get();
    // `/api/generate` is prompt-completion — no message array, no roles,
    // nothing to attach tools to. When this call carries a Runtime V2 tool
    // catalog it must go to the native `/chat` surface instead, which is the
    // only local-Ollama path that can express a tool call at all.
    if (hasNativeToolCatalog(executionOptions)) {
      return this.callOllamaChat(
        resolvedModel,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        abortSignal,
      );
    }
    const requestBody = this.requestBodies.ollama.buildOllamaRequest(
      resolvedModel,
      context,
      threadSettings,
      executionOptions,
      model,
    );
    this.markProviderDispatch(context, abortSignal);
    const response = await httpRequest<OllamaGenerateResponse>({
      url: `${config.OLLAMA_SERVICE_URL}/api/v1/ollama/generate`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: requestBody,
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(abortSignal === undefined ? {} : { signal: abortSignal }),
    });
    if (!response.ok) {
      this.logger.error(
        `callOllama: Ollama returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'OLLAMA_REQUEST_FAILED',
        fallbackMessage: `Ollama service returned status ${String(response.status)}`,
      });
    }
    return this.providerReplies.buildOllamaResponse(
      response.data,
      startTime,
      usedFallback,
      requestBody.prompt,
    );
  }

  // Local-Ollama agent lane. Reuses the exact same translation, transcript
  // rendering and reverse mapping as the Cloud-Ollama lane — the only
  // difference is the hop through ollama-service rather than a direct call.
  private async callOllamaChat(
    resolvedModel: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const config = AppConfig.get();
    const body = this.requestBodies.ollama.buildOllamaChatRequestBody(
      resolvedModel,
      context,
      threadSettings,
      executionOptions,
    );
    this.logger.log(
      `callOllamaChat: POST /ollama/chat model=${resolvedModel} tools=${String(body.tools?.length ?? 0)}`,
    );
    this.markProviderDispatch(context, abortSignal);
    const response = await httpRequest<OllamaChatResponse>({
      url: `${config.OLLAMA_SERVICE_URL}/api/v1/ollama/chat`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { ...body, model: resolvedModel, keepAlive: config.OLLAMA_KEEP_ALIVE },
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(abortSignal === undefined ? {} : { signal: abortSignal }),
    });
    if (!response.ok) {
      this.logger.error(`callOllamaChat: failed status=${String(response.status)}`);
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'OLLAMA_REQUEST_FAILED',
        fallbackMessage: `Ollama service returned status ${String(response.status)}`,
      });
    }
    return this.providerReplies.parseOllamaChatResponse(
      response.data,
      OLLAMA_PROVIDER,
      resolvedModel,
      startTime,
      usedFallback,
      this.requestBodies.buildPromptTextForEstimate(context),
      executionOptions,
    );
  }

  async callLlamacpp(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
  ): Promise<LlmResponse> {
    this.logger.log(`callLlamacpp: provider=${provider} model=${model}`);
    const config = AppConfig.get();
    const requestBody = this.requestBodies.buildChatRequestBody(
      provider,
      model,
      context,
      threadSettings,
      executionOptions,
    );
    const url = `${config.LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions`;
    this.logger.debug(`callLlamacpp: POST ${url}`);
    this.markProviderDispatch(context, context.callAbortSignal);
    const request = {
      url,
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: requestBody,
      timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      ...(context.callAbortSignal === undefined ? {} : { signal: context.callAbortSignal }),
    };
    const preview = this.previewOf(context, provider, StreamedReplyShape.OPENAI_CHAT);
    const response =
      preview === undefined
        ? await httpRequest<OpenAiChatResponse>({ ...request, method: 'POST' })
        : await streamedProviderRequest<OpenAiChatResponse>(request, preview);

    if (!response.ok) {
      this.logger.error(
        `callLlamacpp: llama.cpp returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: 'LLAMACPP_REQUEST_FAILED',
        fallbackMessage: `llama.cpp service returned status ${String(response.status)}`,
      });
    }

    const promptText = this.requestBodies.buildPromptTextForEstimate(context);
    const result = this.providerReplies.parseCloudResponse(
      response.data,
      provider,
      model,
      startTime,
      usedFallback,
      promptText,
      executionOptions,
    );
    this.logger.log(
      `callLlamacpp: completed model=${model} latencyMs=${String(result.latencyMs)} inputTokens=${String(result.inputTokens ?? 0)} outputTokens=${String(result.outputTokens ?? 0)}`,
    );
    return result;
  }

  async callCloudProvider(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings?: ThreadSettings,
    executionOptions?: ExecutionOptions,
    _streamContext?: StreamContext,
    abortSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    this.logger.log(`callCloudProvider: calling ${provider}/${model}`);
    const config = AppConfig.get();
    this.logger.debug(`callCloudProvider: resolving provider config for ${provider}`);
    const { baseUrl, apiKey, gatewayHeaders } =
      await this.connectorConfig.resolveProviderConfig(provider);
    this.logger.debug(`callCloudProvider: config resolved — baseUrl=${baseUrl}`);

    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    // The SAME predicate the body builder uses: a tool-carrying Gemini turn is
    // the OpenAI-compatible body, so it must also go to the compatible URL,
    // headers and parser (it used to hit :generateContent with a
    // chat/completions body whenever a video was attached).
    const isNativeGemini = usesGeminiNativeBody(provider, context, executionOptions);
    const requestBody = await this.requestBodies.buildCloudProviderRequestBody({
      provider,
      model,
      context,
      apiKey,
      threadSettings,
      executionOptions,
      isOllamaConnector,
      abortSignal,
    });
    const isNativeAnthropic = usesAnthropicNativeTransport(provider, executionOptions);
    // gpt-5.6+ tool turns: URL, body and reply are translated together, here.
    // For OPENAI the builder always returns the Chat Completions body.
    const usesResponses = needsOpenAiResponsesApi(
      provider,
      model,
      requestBody as OpenAiChatRequest,
      executionOptions?.vendorServerTools,
    );
    const chatUrl = isNativeAnthropic
      ? buildAnthropicMessagesUrl(baseUrl)
      : resolveCloudProviderUrl(baseUrl, model, isOllamaConnector, isNativeGemini);
    const url = usesResponses ? `${baseUrl}${OPENAI_RESPONSES_PATH}` : chatUrl;
    this.logger.debug(
      `callCloudProvider: request body built — messageCount=${String(countCloudRequestMessages(requestBody))}`,
    );
    this.logger.debug(`callCloudProvider: sending POST to ${url}`);
    this.markProviderDispatch(context, abortSignal);
    const responseData = await this.postCloudProviderRequest(
      provider,
      url,
      // Connector baseUrl — the native-Gemini branch of resolveCloudProviderUrl
      // only trims a path suffix, so the host is the baseUrl's either way.
      declaredHost(baseUrl),
      apiKey,
      isNativeGemini,
      usesResponses
        ? toOpenAiResponsesRequest(
            requestBody as OpenAiChatRequest,
            executionOptions?.vendorServerTools,
          )
        : requestBody,
      config.OLLAMA_GENERATE_TIMEOUT_MS,
      abortSignal,
      gatewayHeaders,
      isNativeAnthropic,
      context,
    );
    this.logger.debug('callCloudProvider: parsing cloud response');
    const promptText = this.requestBodies.buildPromptTextForEstimate(context);
    const result = this.parseCloudProviderResponse(
      usesResponses ? readOpenAiResponsesReply(responseData) : responseData,
      isNativeGemini,
      provider,
      model,
      startTime,
      usedFallback,
      promptText,
      executionOptions,
    );
    this.logger.log(
      `callCloudProvider: completed ${provider}/${model} latencyMs=${String(result.latencyMs)} inputTokens=${String(result.inputTokens ?? 0)} outputTokens=${String(result.outputTokens ?? 0)}`,
    );
    return result;
  }

  private async postCloudProviderRequest(
    provider: string,
    url: string,
    allowedHosts: ReadonlySet<string>,
    apiKey: string,
    isNativeGemini: boolean,
    requestBody: CloudProviderRequestBody | OpenAiResponsesRequest,
    timeoutMs: number,
    abortSignal?: AbortSignal,
    gatewayHeaders?: Record<string, string>,
    isNativeAnthropic = false,
    context?: AssembledContext,
  ): Promise<CloudProviderReply> {
    const providerHeaders = cloudAuthHeaders(apiKey, isNativeGemini, isNativeAnthropic);
    const request = {
      url,
      allowedHosts,
      headers: withConnectorGatewayHeaders(providerHeaders, gatewayHeaders),
      body: requestBody,
      timeoutMs,
      signal: abortSignal,
    };
    const preview =
      context &&
      this.previewOf(
        context,
        provider,
        cloudStreamShape(
          isNativeAnthropic,
          url.endsWith(OPENAI_RESPONSES_PATH),
          isNativeGemini || provider === OLLAMA_CONNECTOR_PROVIDER,
        ),
      );
    const response =
      preview === undefined
        ? await httpRequest<CloudProviderReply>({ ...request, method: 'POST' })
        : await streamedProviderRequest<CloudProviderReply>(request, preview);
    if (!response.ok) {
      this.logger.error(
        `callCloudProvider: ${provider} returned error status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: providerFailureCode(response.status),
        fallbackMessage: `Cloud provider ${provider} returned status ${String(response.status)}`,
      });
    }
    return response.data;
  }

  parseCloudProviderResponse(
    data:
      | OpenAiChatResponse
      | OllamaChatResponse
      | GeminiGenerateContentResponse
      | AnthropicMessagesResponse,
    isNativeGemini: boolean,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText: string,
    executionOptions?: ExecutionOptions,
  ): LlmResponse {
    if (usesAnthropicNativeTransport(provider, executionOptions)) {
      return this.providerReplies.parseAnthropicMessagesResponse(
        data as AnthropicMessagesResponse,
        provider,
        model,
        startTime,
        usedFallback,
        promptText,
        executionOptions,
      );
    }
    if (isNativeGemini) {
      return this.providerReplies.parseGeminiResponse(
        data as GeminiGenerateContentResponse,
        provider,
        model,
        startTime,
        usedFallback,
        promptText,
        executionOptions,
      );
    }
    return provider === OLLAMA_CONNECTOR_PROVIDER
      ? this.providerReplies.parseOllamaChatResponse(
          data as OllamaChatResponse,
          provider,
          model,
          startTime,
          usedFallback,
          promptText,
          executionOptions,
        )
      : this.providerReplies.parseCloudResponse(
          data as OpenAiChatResponse,
          provider,
          model,
          startTime,
          usedFallback,
          promptText,
          executionOptions,
        );
  }

  /** The preview of this call, only on a lane whose stream bills the same as its buffered reply. */
  private previewOf(
    context: AssembledContext,
    provider: string,
    shape: StreamedReplyShape | undefined,
  ): StreamedReplyShapeSink | undefined {
    const sink = context.answerPreview;
    return sink !== undefined && shape !== undefined && ANSWER_PREVIEW_PROVIDERS.has(provider)
      ? { shape, sink }
      : undefined;
  }

  private async resolveModel(model: string): Promise<string> {
    return model !== 'AUTO' ? model : (this.localModelSelection?.resolveDefaultModel() ?? 'AUTO');
  }
}
