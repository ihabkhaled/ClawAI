import {
  OPENROUTER_ALL_EFFORTS,
  OPENROUTER_EFFORT_OFF,
} from '../constants/openrouter-effort.constants';
import {
  CLOUDFLARE_TEXT_GENERATION_TASK,
  COHERE_CHAT_ENDPOINT,
  CONNECTOR_PRESET_CHAT_MODEL_TYPES,
  CONNECTOR_PRESET_CHAT_TAGS,
  CONNECTOR_PRESET_NON_CHAT_MODEL_PATTERN,
  CONNECTOR_PRESET_TOOL_TAGS,
  CONNECTOR_PRESET_VISION_TAGS,
} from '@claw/shared-utilities';
import { PRESET_MODALITY_TEXT } from '../constants/preset-media-kind.constants';
import { ConnectorModelsResponseFormat, type ConnectorPreset } from '@claw/shared-types';
import { type ModelKind, ModelLifecycle, ModelUsageTier } from '../../../generated/prisma';
import {
  bareModelListSchema,
  cloudflareContextWindowSchema,
  type CloudflareModelEntry,
  cloudflareModelEntrySchema,
  cloudflareModelListSchema,
  cohereModelEntrySchema,
  cohereModelListSchema,
  type OpenAICompatibleModelEntry,
  openAICompatibleModelEntrySchema,
  openAICompatibleModelListSchema,
} from '../dto/provider-model-list.dto';
import { CLOUDFLARE_CONTEXT_WINDOW_PROPERTY_ID } from '../constants/model-context-window.constants';
import { type NormalizedModel } from '../types/connectors.types';
import { type PresetModelListEntry } from '../types/provider-api.types';
import { formatModelDisplayName } from './model-display-name.utility';
import { extraUsagePrices, publishedPrices } from './preset-published-prices.utility';
import { microUsdToUsdPerMillionText } from './usd-per-token-price.utility';

/**
 * Flattens any preset's model-list body into one entry shape (ADR-117).
 *
 * Throws when the envelope itself is wrong — a provider that changed its
 * response shape must fail the sync loudly rather than "succeed" with zero
 * models and silently unexpose everything. Individual malformed entries are
 * skipped instead, so one odd model cannot hide the rest.
 */
export function parsePresetModelList(
  format: ConnectorModelsResponseFormat,
  body: unknown,
): PresetModelListEntry[] {
  switch (format) {
    case ConnectorModelsResponseFormat.OPENAI_LIST: {
      return parseOpenAIEntries(
        expectEnvelope(openAICompatibleModelListSchema.safeParse(body)).data,
      );
    }
    case ConnectorModelsResponseFormat.BARE_ARRAY: {
      return parseOpenAIEntries(expectEnvelope(bareModelListSchema.safeParse(body)));
    }
    case ConnectorModelsResponseFormat.COHERE_MODELS: {
      return parseCohereEntries(expectEnvelope(cohereModelListSchema.safeParse(body)).models);
    }
    case ConnectorModelsResponseFormat.CLOUDFLARE_SEARCH: {
      return parseCloudflareEntries(
        expectEnvelope(cloudflareModelListSchema.safeParse(body)).result,
      );
    }
  }
}

/** True when a listed model can answer a chat turn. Any explicit signal wins over the id. */
export function isPresetChatModel(entry: PresetModelListEntry): boolean {
  if (entry.active === false || entry.completionChat === false) {
    return false;
  }
  if (entry.outputModalities.length > 0 && !entry.outputModalities.includes('text')) {
    return false;
  }
  if (entry.type !== undefined) {
    if (!CONNECTOR_PRESET_CHAT_MODEL_TYPES.includes(entry.type.toLowerCase())) {
      return false;
    }
  } else if (entry.tags.length > 0 && !hasAny(entry.tags, CONNECTOR_PRESET_CHAT_TAGS)) {
    // Tags decide only when no `type` does: DeepInfra's tags ARE its type
    // (`chat`, `embed`, `tts`), while Vercel's (`reasoning`, `vision`) are
    // features of a model whose `type` already said it chats.
    return false;
  }
  if (entry.endpoints !== undefined && !entry.endpoints.includes(COHERE_CHAT_ENDPOINT)) {
    return false;
  }
  return entry.taskName !== undefined && entry.taskName !== CLOUDFLARE_TEXT_GENERATION_TASK
    ? false
    : !CONNECTOR_PRESET_NON_CHAT_MODEL_PATTERN.test(entry.id);
}

/**
 * Whether a model accepts images. The provider's own report wins; the preset's
 * narrow id pattern is the fallback for providers that report no modality.
 */
export function presetModelSupportsVision(
  entry: PresetModelListEntry,
  preset: ConnectorPreset,
): boolean {
  return entry.vision === true ||
    entry.inputModalities.includes('image') ||
    hasAny(entry.tags, CONNECTOR_PRESET_VISION_TAGS)
    ? true
    : (preset.visionModelPattern?.test(entry.id.toLowerCase()) ??
        preset.defaultSupportsVision ??
        false);
}

/**
 * Whether a model accepts native tools — only when the provider says so. No
 * report means "unknown", recorded as false: routing an agent run to a model
 * that silently ignores `tools` is worse than not routing it there.
 */
export function presetModelSupportsTools(
  entry: PresetModelListEntry,
  preset: ConnectorPreset,
): boolean {
  return !preset.supportsNativeTools
    ? false
    : entry.functionCalling === true ||
        entry.supportedParameters.includes('tools') ||
        hasAny(entry.tags, CONNECTOR_PRESET_TOOL_TAGS) ||
        preset.defaultSupportsTools === true;
}

/** One listed chat model as a ConnectorModel row. */
export function toNormalizedPresetModel(
  entry: PresetModelListEntry,
  preset: ConnectorPreset,
): NormalizedModel {
  const supportsTools = presetModelSupportsTools(entry, preset);
  return {
    modelKey: entry.id,
    displayName: entry.name ?? formatModelDisplayName(entry.id),
    lifecycle: entry.isDeprecated === true ? ModelLifecycle.DEPRECATED : ModelLifecycle.ACTIVE,
    ...presetUsage(entry),
    capabilities: {
      supportsStreaming: true,
      supportsTools,
      supportsVision: presetModelSupportsVision(entry, preset),
      supportsAudio: false,
      supportsVideoInput: false,
      supportsStructuredOutput: supportsTools,
      ...(entry.effortValues === undefined ? {} : { effortValues: entry.effortValues }),
      ...(entry.contextWindow === undefined ? {} : { maxContextTokens: entry.contextWindow }),
      ...(entry.maxOutputTokens === undefined ? {} : { maxOutputTokens: entry.maxOutputTokens }),
    },
  };
}

function presetUsage(entry: PresetModelListEntry): Pick<NormalizedModel, 'usage'> {
  const { inputCostPerMTokMicroUsd: input, outputCostPerMTokMicroUsd: output } = entry;
  const cached = entry.cachedInputCostPerMTokMicroUsd;
  // Input and output must both be published; one alone is not a price.
  return input === undefined || output === undefined
    ? {}
    : {
        usage: {
          tier: ModelUsageTier.UNKNOWN,
          inputUsdPerMillion: microUsdToUsdPerMillionText(input),
          outputUsdPerMillion: microUsdToUsdPerMillionText(output),
          cachedInputUsdPerMillion:
            cached === undefined ? null : microUsdToUsdPerMillionText(cached),
          ...extraUsagePrices(entry),
        },
      };
}

/**
 * One listed media model (speech, transcription, image, video, decision) as a ConnectorModel
 * row of its own kind. Never a chat row: it starts UNEXPOSED and no chat turn can reach it.
 */
export function toNormalizedPresetMediaModel(
  entry: PresetModelListEntry,
  preset: ConnectorPreset,
  kind: ModelKind,
): NormalizedModel {
  const { usage, ...base } = toNormalizedPresetModel(entry, preset);
  return {
    ...base,
    ...(usage === undefined || !hasTokenPrice(entry, kind) ? {} : { usage }),
    kind,
    kindReason: `${preset.displayName} lists this model as ${kind}, not chat`,
    capabilities: {
      ...base.capabilities,
      supportsTools: false,
      supportsVision: false,
      supportsAudio: kind === 'TRANSCRIPTION',
      supportsStructuredOutput: false,
    },
  };
}

/**
 * Whether a media row may keep the listed price as a token price. Speech is priced per
 * character, transcription per second, images per image or per image token and video per
 * second or video token, while the list puts several of them in the same `prompt` field.
 * Only a decision model and a model that also answers in text are billed by the token;
 * zero there means a per-request price.
 */
function hasTokenPrice(entry: PresetModelListEntry, kind: ModelKind): boolean {
  const byToken = kind === 'DECISION' || entry.outputModalities.includes(PRESET_MODALITY_TEXT);
  return byToken && (entry.inputCostPerMTokMicroUsd ?? 0) > 0;
}

/** The documented catalogue of a preset with no usable list endpoint. */
export function staticPresetModels(preset: ConnectorPreset): NormalizedModel[] {
  return preset.staticModels.map((id) =>
    toNormalizedPresetModel(
      { id, tags: [], inputModalities: [], outputModalities: [], supportedParameters: [] },
      preset,
    ),
  );
}

function expectEnvelope<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) {
    throw new Error('Provider model list has an unexpected shape');
  }
  return result.data;
}

function parseOpenAIEntries(rows: readonly unknown[]): PresetModelListEntry[] {
  return rows.flatMap((row) => {
    const parsed = openAICompatibleModelEntrySchema.safeParse(withIdFallback(row));
    return parsed.success ? [fromOpenAIEntry(parsed.data)] : [];
  });
}

// Some lists name a model with `name` only and call a chat model `type: "text"`
// (AI Horde); map both onto the shape the rest of the parser knows.
function withIdFallback(row: unknown): unknown {
  if (typeof row !== 'object' || row === null) {
    return row;
  }
  const name: unknown = 'name' in row ? row.name : undefined;
  const type: unknown = 'type' in row ? row.type : undefined;
  return {
    ...row,
    ...('id' in row || typeof name !== 'string' ? {} : { id: name }),
    ...(type === 'text' ? { type: 'chat' } : {}),
  };
}

function fromOpenAIEntry(entry: OpenAICompatibleModelEntry): PresetModelListEntry {
  const contextWindow =
    entry.context_length ??
    entry.context_window ??
    entry.max_context_length ??
    entry.max_model_len ??
    entry.metadata?.context_length ??
    undefined;
  const capabilityObject = Array.isArray(entry.capabilities) ? undefined : entry.capabilities;
  const capabilityList = Array.isArray(entry.capabilities) ? entry.capabilities : [];
  const maxOutputTokens =
    entry.top_provider?.max_completion_tokens ?? entry.max_completion_tokens ?? undefined;
  return {
    id: entry.id,
    name: entry.name ?? entry.display_name ?? undefined,
    type: entry.type ?? undefined,
    tags: [...(entry.tags ?? []), ...(entry.metadata?.tags ?? [])],
    contextWindow,
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    ...publishedPrices(entry),
    inputModalities:
      entry.architecture?.input_modalities ??
      entry.modalities?.input ??
      entry.input_modalities ??
      [],
    outputModalities:
      entry.architecture?.output_modalities ??
      entry.modalities?.output ??
      entry.output_modalities ??
      [],
    supportedParameters: entry.supported_parameters ?? [],
    ...(entry.reasoning === undefined || entry.reasoning === null
      ? {}
      : { effortValues: listedReasoningEfforts(entry.reasoning) }),
    completionChat: capabilityObject?.completion_chat ?? undefined,
    functionCalling:
      capabilityObject?.function_calling ?? (capabilityList.includes('tool_calling') || undefined),
    vision: capabilityObject?.vision ?? undefined,
    active: entry.active ?? undefined,
  };
}

/**
 * The levels a listing gives, plus `none` where reasoning can be switched off. The listing never names `none`, and
 * without it the lowest level would switch reasoning ON for a model that is off by default.
 */
function listedReasoningEfforts(reasoning: {
  supported_efforts?: string[] | null | undefined;
  mandatory?: boolean | null | undefined;
}): string[] {
  const listed = reasoning.supported_efforts ?? OPENROUTER_ALL_EFFORTS;
  const levels = listed.filter((value) => value !== OPENROUTER_EFFORT_OFF);
  return reasoning.mandatory === true ? levels : [OPENROUTER_EFFORT_OFF, ...levels];
}

function parseCohereEntries(rows: readonly unknown[]): PresetModelListEntry[] {
  return rows.flatMap((row) => {
    const parsed = cohereModelEntrySchema.safeParse(row);
    if (!parsed.success) {
      return [];
    }
    const features = parsed.data.features ?? [];
    return [
      {
        id: parsed.data.name,
        tags: [],
        contextWindow: parsed.data.context_length ?? undefined,
        inputModalities: features.includes('vision') ? ['text', 'image'] : [],
        outputModalities: [],
        supportedParameters: features.includes('tools') ? ['tools'] : [],
        endpoints: parsed.data.endpoints ?? [],
        isDeprecated: parsed.data.is_deprecated ?? undefined,
      },
    ];
  });
}

function parseCloudflareEntries(rows: readonly unknown[]): PresetModelListEntry[] {
  return rows.flatMap((row) => {
    const parsed = cloudflareModelEntrySchema.safeParse(row);
    return !parsed.success
      ? []
      : [
          {
            id: parsed.data.name,
            tags: [],
            inputModalities: [],
            outputModalities: [],
            supportedParameters: [],
            taskName: parsed.data.task?.name ?? undefined,
            contextWindow: cloudflareContextWindow(parsed.data.properties),
          },
        ];
  });
}

function cloudflareContextWindow(
  properties: CloudflareModelEntry['properties'],
): number | undefined {
  const raw = properties?.find(
    (property) => property.property_id === CLOUDFLARE_CONTEXT_WINDOW_PROPERTY_ID,
  )?.value;
  const parsed = cloudflareContextWindowSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

function hasAny(values: readonly string[], wanted: readonly string[]): boolean {
  return values.some((value) => wanted.includes(value.toLowerCase()));
}
