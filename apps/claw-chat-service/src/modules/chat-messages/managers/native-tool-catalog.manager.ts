import { Logger } from '@nestjs/common';
import { AppConfig } from '../../../app/config/app.config';
import { ANTHROPIC_PROVIDER } from '../../../common/constants';
import { ProviderToolDialect, ToolChoiceMode } from '../../../common/enums';
import { OPENAI_RESPONSES_MAX_TOOLS } from '../constants/openai-responses.constants';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { NormalizedToolCall, TranslatedToolCatalog } from '../types/provider-tool.types';
import { isOpenAiResponsesModel } from '../utilities/openai-responses-route.utility';
import { resolveToolDialect } from '../utilities/provider-tool-dialect.utility';
import {
  normalizeToolCalls,
  translateToolCatalog,
} from '../utilities/provider-tool-translation.utility';

/**
 * The Runtime V2 tool catalog as one provider accepts it, and the reverse
 * mapping of that provider's tool calls. The request builders and the reply
 * parsers read the same translation.
 */
export class NativeToolCatalogManager {
  private readonly logger = new Logger(NativeToolCatalogManager.name);

  // Translates the admitted Runtime V2 tool catalog for one request shape.
  //
  // The dialect is a property of the request SHAPE we are about to build, not
  // of the provider: an Anthropic model sent through the OpenAI-compatible
  // body speaks the OpenAI tool dialect. Callers therefore pass the dialect of
  // the branch they took rather than letting this derive it from the provider.
  //
  // Deterministic on its inputs, so calling it again in the response parser
  // reproduces exactly the same reverse-lookup table without threading state.
  resolveNativeToolCatalog(
    provider: string,
    dialect: ProviderToolDialect,
    executionOptions: ExecutionOptions | undefined,
    // Given when a request is being built: some models also cap the tool count.
    model?: string,
  ): TranslatedToolCatalog | undefined {
    const definitions = this.offeredTools(executionOptions);
    if (executionOptions === undefined || definitions.length === 0) {
      return undefined;
    }
    const config = AppConfig.get();
    if (!config.CHAT_NATIVE_TOOL_CALLING_ENABLED || dialect === ProviderToolDialect.NONE) {
      return undefined;
    }
    // Two independent conditions, both required. The shape dialect says the
    // request body CAN carry tools; the provider table, or the model's own
    // catalog row for a gateway that serves many vendors, says they are served.
    // With neither there is no evidence the field will not simply be rejected.
    if (!this.servesNativeTools(provider, executionOptions)) {
      this.logger.warn(
        `resolveNativeToolCatalog: ${provider}/${model ?? 'model'} has no known native tool surface — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    const translated = translateToolCatalog(definitions, dialect);
    // Over budget is not a reason to fail the turn: the prompt-JSON lane can
    // still carry every tool, so the run continues there.
    if (translated.byteSize > config.CHAT_TOOL_CATALOG_MAX_BYTES) {
      this.logger.warn(
        `resolveNativeToolCatalog: catalog is ${String(translated.byteSize)} bytes, over the ${String(config.CHAT_TOOL_CATALOG_MAX_BYTES)} byte budget — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    if (
      model !== undefined &&
      translated.specs.length > OPENAI_RESPONSES_MAX_TOOLS &&
      isOpenAiResponsesModel(provider, model)
    ) {
      this.logger.warn(
        `resolveNativeToolCatalog: ${String(translated.specs.length)} tools, over the ${String(OPENAI_RESPONSES_MAX_TOOLS)} that ${model} accepts — falling back to the prompt-JSON lane`,
      );
      return undefined;
    }
    return translated;
  }

  /** The tools to offer natively: none once the vendor refused them for this model. */
  private offeredTools(options: ExecutionOptions | undefined): readonly ToolDefinitionDto[] {
    return options?.nativeToolsOff === true ? [] : (options?.toolCatalog ?? []);
  }

  private servesNativeTools(provider: string, options: ExecutionOptions): boolean {
    return (
      options.nativeToolsProven === true ||
      resolveToolDialect(provider, true) !== ProviderToolDialect.NONE
    );
  }

  /**
   * Whether the request built for this model will carry the tools natively.
   *
   * Asked before the prompt is written, so a catalog the provider receives as
   * tools is not written out in full a second time. The same resolver the body
   * builders use answers it, so the two cannot disagree on the provider table,
   * the byte budget or a model's tool limit.
   */
  carriesToolsNatively(
    provider: string,
    model: string,
    executionOptions: ExecutionOptions | undefined,
  ): boolean {
    const catalog = this.resolveNativeToolCatalog(
      provider,
      ProviderToolDialect.OPENAI,
      executionOptions,
      model,
    );
    // The native-PDF body shape drops the tools (see buildCloudProviderRequestBody).
    const bodyDropsTools =
      provider === ANTHROPIC_PROVIDER && AppConfig.get().ENABLE_ANTHROPIC_NATIVE_PDF;
    return catalog !== undefined && !bodyDropsTools;
  }

  // Reverse-maps provider tool calls onto Runtime tool identity. Rebuilding the
  // catalog here is intentional: translateToolCatalog is deterministic, so the
  // lookup is byte-identical to the one used to build the request, with no run
  // state threaded through the request/response boundary.
  extractNativeToolCalls(
    raw: unknown,
    provider: string,
    dialect: ProviderToolDialect,
    executionOptions: ExecutionOptions | undefined,
  ): readonly NormalizedToolCall[] {
    // Asked with "call no tool": a call that comes anyway (a valid one or a mistyped one) is not a request to run it.
    if (executionOptions?.toolChoice === ToolChoiceMode.NONE) return [];
    const toolCatalog = this.resolveNativeToolCatalog(provider, dialect, executionOptions);
    if (!toolCatalog) {
      return [];
    }
    const calls = normalizeToolCalls(raw, dialect, toolCatalog.lookup);
    if (calls.length > 0) {
      this.logger.debug(
        `extractNativeToolCalls: ${String(calls.length)} native tool call(s) — ${calls.map((call) => `${call.toolName}/${call.operation}`).join(', ')}`,
      );
    }
    return calls;
  }
}
