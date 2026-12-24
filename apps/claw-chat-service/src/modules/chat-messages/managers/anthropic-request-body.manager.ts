import { type Logger } from '@nestjs/common';
import { SPEED_PATH_ANTHROPIC_SPEED } from '@claw/shared-utilities';
import { ANTHROPIC_PROVIDER } from '../../../common/constants';
import type { AnthropicMessagesRequest, ThreadSettings } from '../types/execution.types';
import { resolveToolChoicePayload } from '../utilities/provider-tool-dialect.utility';
import { effortLevelForRequest, speedTierForRequest } from '../utilities/provider-effort.utility';
import {
  buildAnthropicToolTurnMessages,
  toAnthropicToolSpecs,
} from '../utilities/provider-tool-translation.utility';
import { ANTHROPIC_TOOL_DEFAULT_MAX_TOKENS } from '../constants/provider-tool.constants';
import {
  CACHED_JSON_BYTES_PER_TOKEN,
  CACHED_TOOL_PROMPT_MARGIN_TOKENS,
} from '../constants/anthropic-prompt-cache.constants';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { ProviderToolDialect } from '../../../common/enums';
import { transformOpenAiMessagesToAnthropic } from '../utilities/anthropic-message-shape.utility';
import { appendTailToConversation } from '../utilities/anthropic-turn-tail.utility';
import { applyAnthropicPromptCache } from '../utilities/anthropic-prompt-cache.utility';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import type { ExecutionOptions } from '../types/execution-options.types';
import { type NativeToolCatalogManager } from './native-tool-catalog.manager';
import {
  applyShortConstraintToOpenAiMessages,
  partitionAnthropicSystem,
  resolveBoundedMaxTokens,
  resolveToolChoiceMode,
  selectAnthropicSystemValue,
  splitSystemTail,
} from '../utilities/provider-request-shape.utility';
import {
  buildAnthropicVendorToolSpecs,
  vendorToolHoldTokens,
} from '../utilities/anthropic-vendor-tools.utility';
import { estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import { type ProviderRequestParamsManager } from './provider-request-params.manager';

/** Anthropic Messages bodies: the cached native transport and the legacy PDF shape. */
export class AnthropicRequestBodyManager {
  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly toolCatalogs: NativeToolCatalogManager,
    private readonly params: ProviderRequestParamsManager,
  ) {}

  // Slice D — Anthropic native Messages API body builder. Routes every
  // OpenAI image_url part through transformOpenAiMessagesToAnthropic so PDFs
  // land as `document` blocks (Anthropic's only shape that lets the model
  // actually read PDF bytes) and images land as `image` blocks.
  buildAnthropicMessagesRequestBody(
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    stream: boolean,
    promptCache: boolean,
  ): AnthropicMessagesRequest {
    // On the cached body the per-turn tail rides at the END of the conversation:
    // anything that differs between turns and sits before the messages would make
    // every message after it a cache miss.
    const { stableContext, systemTail } = splitSystemTail(context, promptCache);
    const openAiMessages = this.contextAssembly.buildChatMessages(stableContext);
    const baseMessages = applyShortConstraintToOpenAiMessages(openAiMessages, executionOptions);
    const { system, systemTexts, conversation } = partitionAnthropicSystem(baseMessages);
    const shape = transformOpenAiMessagesToAnthropic(
      appendTailToConversation(conversation, systemTail),
    );
    if (shape.pdfCount > 0 || shape.imageCount > 0) {
      this.logger.debug(
        `buildAnthropicMessagesRequestBody: transformed pdfCount=${String(shape.pdfCount)} imageCount=${String(shape.imageCount)} for model=${model}`,
      );
    }
    for (const warning of shape.warnings) {
      this.logger.warn(
        `buildAnthropicMessagesRequestBody: dropped part (reason=${warning.reason}) — ${warning.detail}`,
      );
    }
    const toolTurnMessages = buildAnthropicToolTurnMessages(context.toolTurns ?? []);
    const requestBody: AnthropicMessagesRequest = {
      model,
      messages: [...shape.messages, ...toolTurnMessages],
      stream,
    };
    // One block per part, in order: a step only appends parts, so every block
    // before the new ones stays byte-identical and the cache can read it back.
    const systemValue = selectAnthropicSystemValue(promptCache, system, systemTexts);
    if (systemValue !== undefined) {
      requestBody.system = systemValue;
    }
    const anthropicTemperature = this.params.resolveTemperature(
      model,
      threadSettings,
      'buildAnthropicMessagesRequestBody',
    );
    if (anthropicTemperature !== undefined) {
      requestBody.temperature = anthropicTemperature;
    }
    const resolvedMaxTokens = resolveBoundedMaxTokens(threadSettings, executionOptions);
    if (resolvedMaxTokens !== undefined) {
      requestBody.max_tokens = resolvedMaxTokens;
    } else if (toolTurnMessages.length > 0) {
      // Anthropic rejects any Messages request that omits max_tokens, and a
      // tool-loop continuation must never be the request that discovers this.
      requestBody.max_tokens = ANTHROPIC_TOOL_DEFAULT_MAX_TOKENS;
    } else if (promptCache) {
      // The real Messages endpoint REQUIRES max_tokens. Same default the PAYG
      // hold was sized on, so what is sent is what was reserved.
      requestBody.max_tokens = computeDefaultMaxTokensForProvider(
        ANTHROPIC_PROVIDER,
        estimatePromptTokens(this.contextAssembly, context),
      );
    }
    if (promptCache) {
      this.attachAnthropicTools(requestBody, executionOptions);
      this.attachVendorTools(requestBody, executionOptions);
    }
    const anthropicEffort = effortLevelForRequest(
      this.params.resolveEffortForDialect(executionOptions, ProviderToolDialect.ANTHROPIC),
    );
    if (anthropicEffort !== undefined) {
      requestBody.output_config = { effort: anthropicEffort };
    }
    const anthropicSpeed = speedTierForRequest(
      this.params.resolveSpeedForLane(executionOptions, SPEED_PATH_ANTHROPIC_SPEED),
    );
    if (anthropicSpeed !== undefined) {
      requestBody.speed = anthropicSpeed;
    }
    // F093: the one insertion point for Anthropic prompt-cache breakpoints, and
    // only for the cached native transport: the legacy flag-gated body above has
    // no reader for cache usage, so a breakpoint there would be an unbilled write.
    return promptCache ? applyAnthropicPromptCache(requestBody) : requestBody;
  }

  // Tokens a cached native call carries that the text estimate cannot see: the
  // tool catalog and the tool-result history. Zero for any other call.
  cachedToolCatalogTokens(
    provider: string,
    executionOptions: ExecutionOptions | undefined,
    context: AssembledContext,
  ): number {
    if (executionOptions?.anthropicPromptCache !== true) {
      return 0;
    }
    const vendorTokens = this.vendorToolTokens(executionOptions);
    const toolCatalog = this.toolCatalogs.resolveNativeToolCatalog(
      provider,
      ProviderToolDialect.ANTHROPIC,
      executionOptions,
    );
    if (toolCatalog === undefined) {
      return vendorTokens;
    }
    // JSON (braces, quotes, enums) tokenizes near 2.5 bytes per token, not the
    // four of prose, and a short hold is absorbed by the platform. The margin
    // covers the tool-use system prompt Anthropic adds when tools are sent.
    const catalogTokens = Math.ceil(toolCatalog.byteSize / CACHED_JSON_BYTES_PER_TOKEN);
    const toolTurnTokens = Math.ceil(
      Buffer.byteLength(JSON.stringify(context.toolTurns ?? [])) / CACHED_JSON_BYTES_PER_TOKEN,
    );
    return catalogTokens + toolTurnTokens + CACHED_TOOL_PROMPT_MARGIN_TOKENS + vendorTokens;
  }

  // What the hold adds for Anthropic's own tools: their definitions, and the pages the allowed uses can read in.
  private vendorToolTokens(executionOptions: ExecutionOptions | undefined): number {
    const specs = buildAnthropicVendorToolSpecs(executionOptions?.anthropicVendorTools);
    if (specs.length === 0) {
      return 0;
    }
    const definitionTokens = Math.ceil(
      Buffer.byteLength(JSON.stringify(specs)) / CACHED_JSON_BYTES_PER_TOKEN,
    );
    return (
      definitionTokens +
      CACHED_TOOL_PROMPT_MARGIN_TOKENS +
      vendorToolHoldTokens(executionOptions?.anthropicVendorTools)
    );
  }

  // Anthropic runs these tools itself: the body only names them and their own maximum of uses. They sit after the
  // client tools so the client catalog keeps its place in the cached prefix.
  private attachVendorTools(
    requestBody: AnthropicMessagesRequest,
    executionOptions: ExecutionOptions | undefined,
  ): void {
    const specs = buildAnthropicVendorToolSpecs(executionOptions?.anthropicVendorTools);
    if (specs.length === 0) {
      return;
    }
    requestBody.tools = [...(requestBody.tools ?? []), ...specs];
    this.logger.debug(
      `buildAnthropicMessagesRequestBody: attached ${String(specs.length)} vendor tools`,
    );
  }

  // The Runtime tool catalog on the cached native body, in Anthropic's shape. The
  // tools sit first in the cached prefix (tools, system, messages), so the
  // system breakpoint covers them: every turn of a run reads them from cache.
  private attachAnthropicTools(
    requestBody: AnthropicMessagesRequest,
    executionOptions: ExecutionOptions | undefined,
  ): void {
    const toolCatalog = this.toolCatalogs.resolveNativeToolCatalog(
      ANTHROPIC_PROVIDER,
      ProviderToolDialect.ANTHROPIC,
      executionOptions,
    );
    if (!toolCatalog) {
      return;
    }
    const choice = resolveToolChoicePayload(
      resolveToolChoiceMode(executionOptions),
      ProviderToolDialect.ANTHROPIC,
    );
    requestBody.tools = toAnthropicToolSpecs(toolCatalog.specs);
    requestBody.tool_choice = choice.anthropic;
    this.logger.debug(
      `buildAnthropicMessagesRequestBody: attached ${String(toolCatalog.specs.length)} native tools (${String(toolCatalog.byteSize)} bytes)`,
    );
  }

  buildAnthropicNativeStreamingBody(
    model: string,
    context: AssembledContext,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
  ): AnthropicMessagesRequest {
    return this.buildAnthropicMessagesRequestBody(
      model,
      context,
      threadSettings,
      executionOptions,
      true,
      false,
    );
  }
}
