import { VersionDiffStatus } from '@/enums';
import { AssistantModelNeed } from '@/enums/assistant-model-need.enum';
import {
  LowConfidenceAction,
  RouterChainEntryRole,
  RouterConfigurationBillingModel,
  RouterConfigurationMode,
  RouterConfigurationStatus,
  RouterProvider,
} from '@/enums/router-configuration.enum';
import {
  ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER,
  ASSISTANT_MODEL_ROLE_FILE_WRITER,
  ASSISTANT_MODEL_ROLE_HARNESS_COUNCIL,
  ASSISTANT_MODEL_ROLE_RESEARCH_GATE,
  ASSISTANT_MODEL_ROLE_RESEARCH_NOTES,
  ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER,
  ASSISTANT_MODEL_ROLE_RESEARCH_VALIDATION,
  ASSISTANT_MODEL_ROLE_TTS_VOICE,
  ASSISTANT_MODEL_ROLE_VISION_HELPER,
  type AssistantRolePickerRule,
} from '@/types/smart-router-admin.types';

/** Mirrors ROUTER_CONFIGURATION_GLOBAL_SCOPE in claw-routing-service — the
 * only scope that exists today (per-tenant scoping needs a migration first).
 * Sent explicitly rather than relying on the backend's default so every
 * request in this feature is self-describing. */
export const SMART_ROUTER_GLOBAL_SCOPE = 'GLOBAL';

export const SMART_ROUTER_TAB_OVERVIEW = 'overview';
export const SMART_ROUTER_TAB_CHAIN = 'chain';
export const SMART_ROUTER_TAB_REVISIONS = 'revisions';
export const SMART_ROUTER_TAB_REVISION_DETAIL = 'revision-detail';
export const SMART_ROUTER_TAB_PUBLISH = 'publish';
export const SMART_ROUTER_TAB_COMPARE = 'compare';
/** The models that run BESIDE routing — today, the research gate. */
export const SMART_ROUTER_TAB_ASSISTANT = 'assistant';

export const SMART_ROUTER_REVISIONS_PAGE_SIZE = 20;

/** Sentinel Select value for "no status filter" — Radix Select rejects an
 * empty-string item value, so the Revisions tab's "All statuses" option
 * needs a real, reserved value that maps back to `undefined`. */
export const SMART_ROUTER_ALL_STATUSES_VALUE = 'ALL';

/** Defaults mirror the backend's Zod schema defaults for a new chain entry
 * (update-chain-entries.dto.ts) so a freshly opened add-entry form matches
 * what an omitted field would resolve to server-side. */
/**
 * Defaults for a new assistant-model candidate.
 *
 * Small on purpose: the research gate runs before EVERY reply, including the
 * ones that need nothing, so its latency and token budget are paid on messages
 * that gain nothing from it. The token ceiling is only safe because the request
 * disables thinking — a reasoning model with thinking on spends the entire
 * budget before writing a character of the answer, and returns an empty one.
 */
export const ASSISTANT_MODEL_FORM_DEFAULTS = {
  timeoutMs: 6000,
  maxTokens: 64,
} as const;

export const SMART_ROUTER_ENTRY_FORM_DEFAULTS = {
  provider: RouterProvider.ANTHROPIC,
  role: RouterChainEntryRole.PROVIDER_FALLBACK,
  billingModel: RouterConfigurationBillingModel.UNKNOWN,
  attemptTimeoutMs: 1600,
  retries: 0,
  enabled: true,
  skipWhenProviderCircuitOpen: true,
} as const;

/** Full dotted t() key per enum value — `t()` is not type-checked against
 * TranslationDictionary, so these constants are the single place a typo
 * would surface (a broken key here renders literally everywhere it's used).
 * A provider without a key is a brand name, shown as the connector page spells it. */
export const SMART_ROUTER_PROVIDER_LABEL_KEYS: Partial<Record<RouterProvider, string>> = {
  [RouterProvider.OPENAI]: 'smartRouterAdmin.enums.provider.OPENAI',
  [RouterProvider.ANTHROPIC]: 'smartRouterAdmin.enums.provider.ANTHROPIC',
  [RouterProvider.GEMINI]: 'smartRouterAdmin.enums.provider.GEMINI',
  [RouterProvider.DEEPSEEK]: 'smartRouterAdmin.enums.provider.DEEPSEEK',
  [RouterProvider.GROK]: 'smartRouterAdmin.enums.provider.GROK',
  [RouterProvider.AWS_BEDROCK]: 'smartRouterAdmin.enums.provider.AWS_BEDROCK',
  [RouterProvider.OLLAMA]: 'smartRouterAdmin.enums.provider.OLLAMA',
  [RouterProvider.OLLAMA_CLOUD]: 'smartRouterAdmin.enums.provider.OLLAMA_CLOUD',
  [RouterProvider.LLAMACPP]: 'smartRouterAdmin.enums.provider.LLAMACPP',
};

export const SMART_ROUTER_ROLE_LABEL_KEYS: Record<RouterChainEntryRole, string> = {
  [RouterChainEntryRole.PRIMARY]: 'smartRouterAdmin.enums.role.PRIMARY',
  [RouterChainEntryRole.MODEL_FALLBACK]: 'smartRouterAdmin.enums.role.MODEL_FALLBACK',
  [RouterChainEntryRole.PROVIDER_FALLBACK]: 'smartRouterAdmin.enums.role.PROVIDER_FALLBACK',
  [RouterChainEntryRole.PROVIDER_MODEL_FALLBACK]:
    'smartRouterAdmin.enums.role.PROVIDER_MODEL_FALLBACK',
  [RouterChainEntryRole.LAST_RESORT]: 'smartRouterAdmin.enums.role.LAST_RESORT',
  [RouterChainEntryRole.QUALITY_ESCALATION]: 'smartRouterAdmin.enums.role.QUALITY_ESCALATION',
};

export const SMART_ROUTER_STATUS_LABEL_KEYS: Record<RouterConfigurationStatus, string> = {
  [RouterConfigurationStatus.DRAFT]: 'smartRouterAdmin.enums.status.DRAFT',
  [RouterConfigurationStatus.PUBLISHED]: 'smartRouterAdmin.enums.status.PUBLISHED',
  [RouterConfigurationStatus.SUPERSEDED]: 'smartRouterAdmin.enums.status.SUPERSEDED',
};

export const SMART_ROUTER_MODE_LABEL_KEYS: Record<RouterConfigurationMode, string> = {
  [RouterConfigurationMode.CLOUD_FIRST]: 'smartRouterAdmin.enums.mode.CLOUD_FIRST',
  [RouterConfigurationMode.HYBRID]: 'smartRouterAdmin.enums.mode.HYBRID',
  [RouterConfigurationMode.PRIVATE_CLOUD]: 'smartRouterAdmin.enums.mode.PRIVATE_CLOUD',
  [RouterConfigurationMode.LOCAL_ONLY]: 'smartRouterAdmin.enums.mode.LOCAL_ONLY',
};

export const SMART_ROUTER_LOW_CONFIDENCE_ACTION_LABEL_KEYS: Record<LowConfidenceAction, string> = {
  [LowConfidenceAction.QUALITY_ESCALATION_THEN_DETERMINISTIC]:
    'smartRouterAdmin.enums.lowConfidenceAction.QUALITY_ESCALATION_THEN_DETERMINISTIC',
  [LowConfidenceAction.DETERMINISTIC_ONLY]:
    'smartRouterAdmin.enums.lowConfidenceAction.DETERMINISTIC_ONLY',
  [LowConfidenceAction.FAIL_CLOSED]: 'smartRouterAdmin.enums.lowConfidenceAction.FAIL_CLOSED',
};

export const SMART_ROUTER_BILLING_MODEL_LABEL_KEYS: Record<
  RouterConfigurationBillingModel,
  string
> = {
  [RouterConfigurationBillingModel.TOKEN]: 'smartRouterAdmin.enums.billingModel.TOKEN',
  [RouterConfigurationBillingModel.REQUEST]: 'smartRouterAdmin.enums.billingModel.REQUEST',
  [RouterConfigurationBillingModel.SUBSCRIPTION]:
    'smartRouterAdmin.enums.billingModel.SUBSCRIPTION',
  [RouterConfigurationBillingModel.USAGE_LIMIT]: 'smartRouterAdmin.enums.billingModel.USAGE_LIMIT',
  [RouterConfigurationBillingModel.UNKNOWN]: 'smartRouterAdmin.enums.billingModel.UNKNOWN',
};

export const SMART_ROUTER_STATUS_BADGE_VARIANT: Record<
  RouterConfigurationStatus,
  'secondary' | 'success' | 'outline'
> = {
  [RouterConfigurationStatus.DRAFT]: 'secondary',
  [RouterConfigurationStatus.PUBLISHED]: 'success',
  [RouterConfigurationStatus.SUPERSEDED]: 'outline',
};

export const SMART_ROUTER_DIFF_STATUS_LABEL_KEYS: Record<VersionDiffStatus, string> = {
  [VersionDiffStatus.ADDED]: 'smartRouterAdmin.enums.diffStatus.ADDED',
  [VersionDiffStatus.REMOVED]: 'smartRouterAdmin.enums.diffStatus.REMOVED',
  [VersionDiffStatus.CHANGED]: 'smartRouterAdmin.enums.diffStatus.CHANGED',
  [VersionDiffStatus.UNCHANGED]: 'smartRouterAdmin.enums.diffStatus.UNCHANGED',
};

export const SMART_ROUTER_DIFF_STATUS_BADGE_VARIANT: Record<
  VersionDiffStatus,
  'success' | 'destructive' | 'warning' | 'secondary'
> = {
  [VersionDiffStatus.ADDED]: 'success',
  [VersionDiffStatus.REMOVED]: 'destructive',
  [VersionDiffStatus.CHANGED]: 'warning',
  [VersionDiffStatus.UNCHANGED]: 'secondary',
};

/** The chat catalogue's name for a provider where the router spells it differently. */
export const CATALOG_PROVIDER_TO_ROUTER_PROVIDER: Readonly<Record<string, RouterProvider>> = {
  OLLAMA: RouterProvider.OLLAMA_CLOUD,
  'local-ollama': RouterProvider.OLLAMA,
};

const OLLAMA_ONLY: readonly RouterProvider[] = [RouterProvider.OLLAMA_CLOUD, RouterProvider.OLLAMA];
/** The research gate may end its list with Gemini, its last backup (routing-service allows the same three). */
const OLLAMA_OR_GEMINI: readonly RouterProvider[] = [...OLLAMA_ONLY, RouterProvider.GEMINI];

/**
 * What each assistant role can run: the kind of model it needs, and the only providers its caller
 * can dial (routing-service refuses any other). No `providers` means every provider.
 */
export const ASSISTANT_ROLE_PICKER_RULES: Readonly<Record<string, AssistantRolePickerRule>> = {
  [ASSISTANT_MODEL_ROLE_HARNESS_COUNCIL]: { need: AssistantModelNeed.Text, providers: OLLAMA_ONLY },
  [ASSISTANT_MODEL_ROLE_RESEARCH_GATE]: {
    need: AssistantModelNeed.Text,
    providers: OLLAMA_OR_GEMINI,
  },
  [ASSISTANT_MODEL_ROLE_RESEARCH_VALIDATION]: {
    need: AssistantModelNeed.Text,
    providers: [RouterProvider.GEMINI, RouterProvider.OLLAMA_CLOUD],
  },
  [ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER]: {
    need: AssistantModelNeed.Text,
    providers: [RouterProvider.GEMINI, RouterProvider.OLLAMA_CLOUD],
  },
  [ASSISTANT_MODEL_ROLE_RESEARCH_NOTES]: {
    need: AssistantModelNeed.Text,
    providers: [RouterProvider.GEMINI, RouterProvider.OLLAMA_CLOUD],
  },
  [ASSISTANT_MODEL_ROLE_FILE_WRITER]: { need: AssistantModelNeed.Text },
  [ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER]: { need: AssistantModelNeed.Text },
  [ASSISTANT_MODEL_ROLE_VISION_HELPER]: { need: AssistantModelNeed.Vision },
  [ASSISTANT_MODEL_ROLE_TTS_VOICE]: {
    need: AssistantModelNeed.Speech,
    // routing-service accepts the same four for TTS_VOICE (assistant-role-provider.constants.ts).
    providers: [
      RouterProvider.GEMINI,
      RouterProvider.GROK,
      RouterProvider.OPENROUTER,
      RouterProvider.OPENAI,
    ],
  },
};
/** Speech models say so in their id (`tts-1`, `gemini-3.8-flash-lite-tts`, `grok-tts`). */
export const SPEECH_MODEL_ID_PATTERN = /tts/iu;
/** Music models are audio output too, but they are not read-aloud voices (same family as the shared audio-output pattern). */
export const MUSIC_MODEL_ID_PATTERN = /(?:^|[/_.:-])(?:lyria|music|musicgen)(?:[_.:-]|$)/iu;
/** A deployment with one of these in its id makes or hears media: it cannot route a message. */
export const NON_ROUTING_MODEL_ID_PATTERN =
  /image|imagen|dall-e|sora|veo|tts|whisper|transcribe|audio|realtime|embedding|moderation/iu;
export const SMART_ROUTER_ROLE_OPTIONS: readonly RouterChainEntryRole[] =
  Object.values(RouterChainEntryRole);
export const SMART_ROUTER_BILLING_MODEL_OPTIONS: readonly RouterConfigurationBillingModel[] =
  Object.values(RouterConfigurationBillingModel);
export const SMART_ROUTER_STATUS_FILTER_OPTIONS: readonly RouterConfigurationStatus[] =
  Object.values(RouterConfigurationStatus);
export const SMART_ROUTER_MODE_OPTIONS: readonly RouterConfigurationMode[] =
  Object.values(RouterConfigurationMode);
export const SMART_ROUTER_LOW_CONFIDENCE_ACTION_OPTIONS: readonly LowConfidenceAction[] =
  Object.values(LowConfidenceAction);
