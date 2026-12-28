// Translates the admitted Runtime V2 tool catalog into provider-native tool
// specs, and translates provider tool calls back into the exact field set
// `toolInvocationSchema` requires.
//
// Shape decision: ONE native function per tool, with `operation` and `targetId`
// lifted into the function's parameter schema.
//
// Why not one function per operation: the registered catalog is 17 tools over
// ~145 operations. 145 functions blows every provider's practical catalog size
// and dominates the per-turn token budget. Why lifting works: a Runtime V2
// `inputSchema` is already a flat superset covering all of a tool's
// operations, while `operation` and `targetId` live *outside* `arguments` in
// `ToolInvocation`. Lifting them into the schema is therefore lossless and the
// reverse mapping is total.
//
// Deliberately NOT enabling OpenAI `strict: true`: strict mode requires every
// property to appear in `required` at every nesting level, and Runtime V2
// schemas emit `required: []`. Enabling it would reject the whole catalog.
//
// Pure: no I/O, no logger, no vendor SDK.

import { ProviderToolDialect } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type {
  AnthropicContentBlock,
  AnthropicMessage,
} from '../types/anthropic-message-shape.types';
import type { OllamaChatMessage, OpenAiChatMessage } from '../types/execution.types';
import type {
  AnthropicToolSpec,
  NormalizedToolCall,
  OpenAiToolSpec,
  ProviderToolSpec,
  RawToolCall,
  ToolNameLookup,
  ToolNameLookupEntry,
  TranslatedToolCatalog,
} from '../types/provider-tool.types';
import type { ToolTurn, ToolTurnCall } from '../types/tool-turn.types';
import {
  ANTHROPIC_TEXT_BLOCK_TYPE,
  ANTHROPIC_TOOL_RESULT_BLOCK_TYPE,
  ANTHROPIC_TOOL_USE_BLOCK_TYPE,
  GEMINI_SKIP_THOUGHT_SIGNATURE_VALIDATOR,
  PROVIDER_TOOL_FUNCTION_TYPE,
  PROVIDER_TOOL_SCHEMA_TYPE_OBJECT,
  PROVIDER_TOOL_SCHEMA_TYPE_STRING,
  ROLE_ASSISTANT,
  ROLE_TOOL,
  ROLE_USER,
  SYNTHETIC_TOOL_CALL_ID_PREFIX,
  TOOL_ARGUMENTS_PROPERTY,
  TOOL_OPERATION_PROPERTY,
  TOOL_RESULT_CONTENT_MAX_CHARS,
  TOOL_RESULT_TRUNCATION_MARKER,
  TOOL_TARGET_ID_PROPERTY,
} from '../constants/provider-tool.constants';
import { GEMINI_PROVIDER } from '../../../common/constants/execution.constants';
import { RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE } from '../constants/runtime-v2-model-output.constants';
import { sanitizeNativeToolName } from './native-tool-name.utility';
import { repairArgMarkup, splitCallName } from './native-tool-markup.utility';

export { sanitizeNativeToolName };

export function translateToolCatalog(
  definitions: readonly ToolDefinitionDto[],
  dialect: ProviderToolDialect,
): TranslatedToolCatalog {
  const specs: ProviderToolSpec[] = [];
  const lookup = new Map<string, ToolNameLookupEntry>();

  for (const definition of definitions) {
    const nativeName = sanitizeNativeToolName(definition.name);
    const existing = lookup.get(nativeName);
    if (existing) {
      throw new BusinessException(
        `Tool names "${existing.toolName}" and "${definition.name}" both map to the native name "${nativeName}"`,
        'RUNTIME_TOOL_CATALOG_INVALID',
      );
    }
    lookup.set(nativeName, {
      nativeName,
      toolName: definition.name,
      toolVersion: definition.version,
      operations: definition.operations,
      targetIds: definition.targetIds,
    });
    specs.push(buildToolSpec(definition, nativeName, dialect));
  }

  return { specs, lookup, byteSize: Buffer.byteLength(JSON.stringify(specs), 'utf8') };
}

// Narrowing accessors. `translateToolCatalog` returns the union because the
// dialect is a runtime value; these recover the concrete shape without a type
// assertion, so a dialect/shape mismatch yields an empty tool list (visible in
// the request) rather than a body the provider rejects with an opaque 400.
export function toOpenAiToolSpecs(specs: readonly ProviderToolSpec[]): OpenAiToolSpec[] {
  return specs.filter((spec): spec is OpenAiToolSpec => 'function' in spec);
}

export function toAnthropicToolSpecs(specs: readonly ProviderToolSpec[]): AnthropicToolSpec[] {
  return specs.filter((spec): spec is AnthropicToolSpec => 'input_schema' in spec);
}

// Recovers `{toolName, toolVersion, operation, targetId, arguments}` from a raw
// provider response. Throws rather than guessing: a wrong reverse mapping would
// dispatch a potentially destructive tool, so an explicit repairable failure is
// strictly safer than a best-effort match.
export function normalizeToolCalls(
  raw: unknown,
  dialect: ProviderToolDialect,
  lookup: ToolNameLookup,
): readonly NormalizedToolCall[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const calls: NormalizedToolCall[] = [];
  for (const [index, entry] of raw.entries()) {
    const extracted = extractRawCall(entry, dialect, index);
    if (!extracted) continue;
    calls.push(normalizeSingleCall(extracted, lookup));
  }
  return calls;
}

// ── Per-dialect transcript rendering ────────────────────────────────────────
//
// Each dialect renders the same neutral ToolTurn into its own wire shape.
// Anthropic is the reason this is not a single canonical shape converted
// downstream: its tool result is a `user` turn carrying `tool_result` blocks,
// which a role-preserving transform cannot produce from an OpenAI `tool` turn.

export function buildOpenAiToolTurnMessages(
  turns: readonly ToolTurn[],
  provider?: string,
  // Only for a request that goes to OpenAI's Responses API: Chat Completions refuses the field.
  replayOpenAiReasoning = false,
): readonly OpenAiChatMessage[] {
  const toGemini = provider?.toUpperCase() === GEMINI_PROVIDER;
  const messages: OpenAiChatMessage[] = [];
  for (const turn of turns) {
    messages.push({
      role: ROLE_ASSISTANT,
      content: turn.assistantText,
      tool_calls: turn.calls.map((call, position) => ({
        id: call.callId,
        type: PROVIDER_TOOL_FUNCTION_TYPE,
        function: { name: call.nativeName, arguments: JSON.stringify(call.arguments) },
        ...(toGemini ? geminiExtraContent(call, position) : {}),
        ...(replayOpenAiReasoning ? openAiExtraContent(call) : {}),
      })),
    });
    for (const result of turn.results) {
      messages.push({
        role: ROLE_TOOL,
        content: truncateToolResultContent(result.content),
        tool_call_id: result.callId,
      });
    }
  }
  return messages;
}

// The normalized call as the tool loops keep it for the next request.
export function toToolTurnCall(call: NormalizedToolCall): ToolTurnCall {
  return {
    callId: call.callId,
    nativeName: call.nativeName,
    arguments: call.arguments,
    ...(call.providerExtraContent === undefined
      ? {}
      : { providerExtraContent: call.providerExtraContent }),
  };
}

export function buildOllamaToolTurnMessages(
  turns: readonly ToolTurn[],
): readonly OllamaChatMessage[] {
  const messages: OllamaChatMessage[] = [];
  for (const turn of turns) {
    messages.push({
      role: ROLE_ASSISTANT,
      content: turn.assistantText,
      tool_calls: turn.calls.map((call) => ({
        id: call.callId,
        type: PROVIDER_TOOL_FUNCTION_TYPE,
        function: { name: call.nativeName, arguments: call.arguments },
      })),
    });
    for (const result of turn.results) {
      messages.push({
        role: ROLE_TOOL,
        content: truncateToolResultContent(result.content),
        tool_call_id: result.callId,
      });
    }
  }
  return messages;
}

export function buildAnthropicToolTurnMessages(
  turns: readonly ToolTurn[],
): readonly AnthropicMessage[] {
  const messages: AnthropicMessage[] = [];
  for (const turn of turns) {
    const assistantBlocks: AnthropicContentBlock[] = [];
    if (turn.assistantText.trim().length > 0) {
      assistantBlocks.push({ type: ANTHROPIC_TEXT_BLOCK_TYPE, text: turn.assistantText });
    }
    for (const call of turn.calls) {
      assistantBlocks.push({
        type: ANTHROPIC_TOOL_USE_BLOCK_TYPE,
        id: call.callId,
        name: call.nativeName,
        input: call.arguments,
      });
    }
    messages.push({ role: ROLE_ASSISTANT, content: assistantBlocks });
    if (turn.results.length > 0) {
      messages.push({
        role: ROLE_USER,
        content: turn.results.map((result) => ({
          type: ANTHROPIC_TOOL_RESULT_BLOCK_TYPE,
          tool_use_id: result.callId,
          content: truncateToolResultContent(result.content),
          is_error: result.isError,
        })),
      });
    }
  }
  return messages;
}

export function truncateToolResultContent(content: string): string {
  return content.length <= TOOL_RESULT_CONTENT_MAX_CHARS
    ? content
    : content.slice(0, TOOL_RESULT_CONTENT_MAX_CHARS) + TOOL_RESULT_TRUNCATION_MARKER;
}

// Only Gemini is sent `extra_content`: it is not part of the OpenAI shape, and another provider
// may refuse it. Gemini signs the first call of a step, so only that one needs the skip value.
function geminiExtraContent(
  call: ToolTurnCall,
  position: number,
): { extra_content?: Record<string, unknown> } {
  // Only Google's own key: a fallback mid-loop must not hand Gemini another provider's data.
  const google = call.providerExtraContent?.['google'];
  if (google !== undefined) {
    return { extra_content: { google } };
  }
  return position === 0
    ? { extra_content: { google: { thought_signature: GEMINI_SKIP_THOUGHT_SIGNATURE_VALIDATOR } } }
    : {};
}

function openAiExtraContent(call: ToolTurnCall): { extra_content?: Record<string, unknown> } {
  const openai = call.providerExtraContent?.['openai'];
  return openai === undefined ? {} : { extra_content: { openai } };
}

// ── internals ───────────────────────────────────────────────────────────────

function buildToolSpec(
  definition: ToolDefinitionDto,
  nativeName: string,
  dialect: ProviderToolDialect,
): ProviderToolSpec {
  const description = `${definition.description}\n\nOperations: ${definition.operations.join(', ')}`;
  // A local `$ref` ("#/$defs/…") is resolved from the schema ROOT, so the definitions
  // cannot stay behind when the input schema is wrapped under `arguments`.
  const { $defs, definitions, ...argumentsSchema } = definition.inputSchema;
  const parameters = {
    type: PROVIDER_TOOL_SCHEMA_TYPE_OBJECT,
    properties: {
      [TOOL_OPERATION_PROPERTY]: {
        type: PROVIDER_TOOL_SCHEMA_TYPE_STRING,
        enum: [...definition.operations],
      },
      [TOOL_TARGET_ID_PROPERTY]: {
        type: PROVIDER_TOOL_SCHEMA_TYPE_STRING,
        enum: [...definition.targetIds],
      },
      // Verbatim. The Runtime contract already bounds this object, and any
      // rewriting here would let the model be told a schema the executor does
      // not actually enforce.
      [TOOL_ARGUMENTS_PROPERTY]: argumentsSchema,
    },
    required: [TOOL_OPERATION_PROPERTY, TOOL_TARGET_ID_PROPERTY, TOOL_ARGUMENTS_PROPERTY],
    additionalProperties: false,
    ...($defs === undefined ? {} : { $defs }),
    ...(definitions === undefined ? {} : { definitions }),
  };

  if (dialect === ProviderToolDialect.ANTHROPIC) {
    const anthropicSpec: AnthropicToolSpec = {
      name: nativeName,
      description,
      input_schema: parameters,
    };
    return anthropicSpec;
  }
  const openAiSpec: OpenAiToolSpec = {
    type: PROVIDER_TOOL_FUNCTION_TYPE,
    function: { name: nativeName, description, parameters },
  };
  return openAiSpec;
}

function extractRawCall(
  entry: unknown,
  dialect: ProviderToolDialect,
  index: number,
): RawToolCall | undefined {
  if (typeof entry !== 'object' || entry === null) {
    return undefined;
  }
  const record = entry as Record<string, unknown>;
  if (dialect === ProviderToolDialect.ANTHROPIC) {
    return record['type'] !== ANTHROPIC_TOOL_USE_BLOCK_TYPE
      ? undefined
      : {
          callId: readString(record['id']) ?? synthesizeCallId(index),
          nativeName: readString(record['name']) ?? '',
          payload: record['input'],
        };
  }
  const fn = record['function'];
  if (typeof fn !== 'object' || fn === null) {
    return undefined;
  }
  const fnRecord = fn as Record<string, unknown>;
  return {
    callId: readString(record['id']) ?? synthesizeCallId(index),
    nativeName: readString(fnRecord['name']) ?? '',
    // OpenAI-compatible providers send a JSON *string* here; native Ollama and
    // Anthropic send an object. Parsing is deferred to parseArgumentPayload so
    // both shapes converge without a per-dialect branch at every call site.
    payload: fnRecord['arguments'],
    extraContent: readRecord(record['extra_content']),
  };
}

function normalizeSingleCall(extracted: RawToolCall, lookup: ToolNameLookup): NormalizedToolCall {
  const markup = splitCallName(extracted.nativeName);
  const entry = resolveLookupEntry(markup.nativeName, lookup);
  const payload = repairArgMarkup({
    ...parseArgumentPayload(extracted.payload, entry.toolName),
    ...markup.pairs,
  });
  const { operation, targetId, args } = readCallShape(payload, entry);
  if (operation === undefined || !entry.operations.includes(operation)) {
    throw new BusinessException(
      `Model requested unknown operation "${String(operation)}" on tool "${entry.toolName}". Use operation ${entry.operations.join(', ')}.`,
      'MODEL_TOOL_ARGUMENT_INVALID',
    );
  }
  if (targetId === undefined || !entry.targetIds.includes(targetId)) {
    throw new BusinessException(
      `Model requested unknown target "${String(targetId)}" on tool "${entry.toolName}". Use targetId ${entry.targetIds.join(', ')}.`,
      'MODEL_TOOL_ARGUMENT_INVALID',
    );
  }
  return {
    callId: extracted.callId,
    nativeName: entry.nativeName,
    toolName: entry.toolName,
    toolVersion: entry.toolVersion,
    operation,
    targetId,
    arguments: args,
    ...(extracted.extraContent === undefined
      ? {}
      : { providerExtraContent: extracted.extraContent }),
  };
}

// The system prompt names tools by their Runtime name ("workspace.files") while
// the native spec carries the sanitized one ("workspace_files"), and models use
// either. Both resolve to the same admitted entry; nothing else does.
function resolveLookupEntry(nativeName: string, lookup: ToolNameLookup): ToolNameLookupEntry {
  const entry = lookup.get(nativeName) ?? lookup.get(sanitizeNativeToolName(nativeName));
  if (entry !== undefined) return entry;
  const known = [...lookup.values()].map((candidate) => candidate.nativeName).join(', ');
  throw new BusinessException(
    `Model requested unknown tool "${nativeName}". Call one of: ${known}.`,
    'MODEL_TOOL_UNKNOWN',
  );
}

// Models flatten the call as often as they nest it: the input fields at the top
// level beside `operation`, or `operation` inside `arguments`. Both are read
// back into the one shape; the admitted-catalog check that follows is what
// decides whether the result is allowed.
function readCallShape(
  payload: Record<string, unknown>,
  entry: ToolNameLookupEntry,
): { operation: string | undefined; targetId: string | undefined; args: Record<string, unknown> } {
  const {
    [TOOL_OPERATION_PROPERTY]: outerOperation,
    [TOOL_TARGET_ID_PROPERTY]: outerTarget,
    [TOOL_ARGUMENTS_PROPERTY]: nested,
    ...loose
  } = payload;
  const args = readNestedArguments(nested, loose, entry.toolName);
  const { [TOOL_OPERATION_PROPERTY]: innerOperation, ...rest } = args;
  // One admitted operation or target is not a guess; gemini-3.5-flash-lite leaves both out
  // (live 2026-11-29). With more than one, a missing field still fails.
  const onlyOperation = entry.operations.length === 1 ? entry.operations[0] : undefined;
  const operation = readString(outerOperation) ?? readString(innerOperation) ?? onlyOperation;
  const onlyTarget = entry.targetIds.length === 1 ? entry.targetIds[0] : undefined;
  return {
    operation,
    targetId: readString(outerTarget) ?? onlyTarget,
    args:
      readString(outerOperation) === undefined && readString(innerOperation) !== undefined
        ? rest
        : args,
  };
}

// A model can put the whole input in `arguments` as a JSON string, or leave it
// as an empty object with the fields beside `operation`. Reading either as {}
// sent a large file write to the user's machine as an empty call (live
// 2026-12-24), so a string is parsed, a non-object is rejected so the model is
// asked again, and only a missing or empty value falls back to the loose fields.
function readNestedArguments(
  nested: unknown,
  loose: Record<string, unknown>,
  toolName: string,
): Record<string, unknown> {
  if (typeof nested === 'string' && nested.trim().length > 0) {
    return parseArgumentPayload(nested, toolName);
  }
  const record = readRecord(nested);
  if (record !== undefined && Object.keys(record).length > 0) {
    return record;
  }
  if (Array.isArray(nested) || typeof nested === 'number' || typeof nested === 'boolean') {
    throw new BusinessException(
      `Tool "${toolName}" arguments were not an object`,
      'MODEL_TOOL_ARGUMENT_INVALID',
    );
  }
  return loose;
}

function parseArgumentPayload(payload: unknown, toolName: string): Record<string, unknown> {
  if (typeof payload === 'string') {
    // An OpenAI-compatible provider that decides to emit no arguments sends an
    // empty string rather than "{}".
    if (payload.trim().length === 0) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(payload);
      return (
        readRecord(parsed) ??
        (() => {
          throw new BusinessException(
            `Tool "${toolName}" arguments did not parse to an object`,
            'MODEL_TOOL_ARGUMENT_INVALID',
          );
        })()
      );
    } catch (error: unknown) {
      if (error instanceof BusinessException) throw error;
      // A call cut off by the output-token limit is not a syntax error: it needs
      // the shrinking repairs, not the single one an invalid body gets.
      if (isTruncatedNativeArguments(payload)) {
        throw new BusinessException(
          RUNTIME_V2_TRUNCATED_TOOL_CALL_MESSAGE,
          'MODEL_TOOL_ARGUMENT_INVALID',
        );
      }
      throw new BusinessException(
        `Tool "${toolName}" arguments were not valid JSON`,
        'MODEL_TOOL_ARGUMENT_INVALID',
      );
    }
  }
  const record = readRecord(payload);
  if (!record) {
    throw new BusinessException(
      `Tool "${toolName}" arguments were missing or not an object`,
      'MODEL_TOOL_ARGUMENT_INVALID',
    );
  }
  return record;
}

// A native argument string that opens an object and stops mid-document: the
// missing closing brace is what tells a cut-off object from a complete one that
// merely failed to parse.
function isTruncatedNativeArguments(payload: string): boolean {
  const text = payload.trim();
  return text.startsWith('{') && !text.endsWith('}');
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value !== 'object' || value === null || Array.isArray(value)
    ? undefined
    : (value as Record<string, unknown>);
}

function synthesizeCallId(index: number): string {
  return `${SYNTHETIC_TOOL_CALL_ID_PREFIX}${String(index)}`;
}
