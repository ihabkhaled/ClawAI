import { type Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import type { GeminiNativeChatRequest, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { buildGeminiRequestBody } from '../utilities/gemini-request-builder.utility';
import type {
  GeminiFileUploadFn,
  GeminiServerToolEntry,
  GeminiServerToolSelection,
} from '../types/gemini.types';
import { buildGeminiServerTools } from '../utilities/gemini-server-tools.utility';
import { type GeminiFilesApiManager } from './gemini-files-api.manager';
import type { ExecutionOptions } from '../types/execution-options.types';
import {
  applyShortConstraintToOpenAiMessages,
  resolveBoundedMaxTokens,
  resolveGeminiFileIdForUpload,
} from '../utilities/provider-request-shape.utility';
import { type ProviderRequestParamsManager } from './provider-request-params.manager';
import { ProviderToolDialect } from '../../../common/enums';
import { geminiNativeThinkingConfig } from '../utilities/gemini-native-thinking.utility';
import { effortLevelForRequest } from '../utilities/provider-effort.utility';

/** Gemini native generateContent bodies, with large attachments sent through the Files API. */
export class GeminiRequestBodyManager {
  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly geminiFilesApiManager: GeminiFilesApiManager,
    private readonly params: ProviderRequestParamsManager,
  ) {}

  // Slice D — Gemini native generateContent body builder. Routes every
  // OpenAI image_url part through buildGeminiRequestBody, uploading large
  // payloads to the Files API via GeminiFilesApiManager and inlining the
  // rest as base64. Upload failures propagate so oversized data is never
  // copied back into an invalid inline request.
  async buildGeminiNativeRequestBody(
    model: string,
    context: AssembledContext,
    apiKey: string,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    abortSignal?: AbortSignal,
    serverTools?: GeminiServerToolSelection,
  ): Promise<GeminiNativeChatRequest> {
    const config = AppConfig.get();
    const openAiMessages = this.contextAssembly.buildGeminiChatMessages(context);
    const baseMessages = applyShortConstraintToOpenAiMessages(openAiMessages, executionOptions);
    const fileUploadFn = this.buildGeminiFileUploadFn(context, apiKey, abortSignal);
    const shape = await buildGeminiRequestBody(
      baseMessages,
      fileUploadFn,
      config.GEMINI_FILES_API_SIZE_THRESHOLD_BYTES,
    );
    if (shape.fileDataCount > 0 || shape.inlineCount > 0) {
      this.logger.debug(
        `buildGeminiNativeRequestBody: parts inline=${String(shape.inlineCount)} file_data=${String(shape.fileDataCount)} for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildGeminiNativeRequestBody: part warning (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const requestBody: GeminiNativeChatRequest = {
      contents: shape.body.contents,
    };
    if (shape.body.systemInstruction !== undefined) {
      requestBody.systemInstruction = shape.body.systemInstruction;
    }
    const temperature = this.params.resolveTemperature(
      model,
      threadSettings,
      'buildGeminiNativeRequestBody',
    );
    const maxOutputTokens = resolveBoundedMaxTokens(threadSettings, executionOptions);
    const thinkingConfig = geminiNativeThinkingConfig(
      model,
      effortLevelForRequest(
        this.params.resolveEffortForDialect(executionOptions, ProviderToolDialect.OPENAI),
      ),
    );
    if (
      temperature !== undefined ||
      maxOutputTokens !== undefined ||
      thinkingConfig !== undefined
    ) {
      requestBody.generationConfig = {
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(thinkingConfig !== undefined ? { thinkingConfig } : {}),
      };
    }
    const tools = buildGeminiServerTools(serverTools);
    if (tools === undefined) {
      return requestBody;
    }
    const withTools: GeminiNativeChatRequest & { tools: GeminiServerToolEntry[] } = {
      ...requestBody,
      tools,
    };
    return withTools;
  }

  // Builds the per-attachment upload function the Gemini request builder
  // invokes for each large `image_url` part. We look up the matching file
  // from the assembled context (matching by base64 content) so we can pass
  // its `id` as the cache key — same attachment across compare lanes is
  // uploaded once.
  private buildGeminiFileUploadFn(
    context: AssembledContext,
    apiKey: string,
    abortSignal?: AbortSignal,
  ): GeminiFileUploadFn {
    const manager = this.geminiFilesApiManager;
    return async (data: Buffer, mimeType: string): Promise<string> => {
      const fileId = resolveGeminiFileIdForUpload(context, data, mimeType);
      return manager.getCachedOrUpload(fileId, data, mimeType, apiKey, abortSignal);
    };
  }
}
