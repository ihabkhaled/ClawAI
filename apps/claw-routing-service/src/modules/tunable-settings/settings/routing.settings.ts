import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingRelationOperator,
  SettingType,
} from '@claw/shared-settings';

import { accessClassSettings } from '../../router-models/settings/access-class.settings';
import { fileUnderstandingSettings } from '../../routing/settings/file-understanding.settings';
import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number routing-service owns (rule 76, ADR-295). A default here is the value the code used
 * before the key became a setting, so the first deploy changes nothing. Bounds come from the real limit of each
 * number, not from the default plus a margin. Every key is read at the moment of use, so a change applies on the
 * next request (`appliesAt` live), and every key fails to its default: a router that refused to plan or to
 * trip a breaker because the registry was unreadable would stop routing, which is worse than the old numbers.
 * The three breaker keys decide when a provider is taken out of rotation, so they are dangerous (a written
 * reason of ten characters and a change alert); the planner and analyzer keys decide how long a routing turn
 * may wait on the router model, so they are caution. The file-understanding keys live beside their reader.
 */
const definitions = {
  cbFailureThreshold: defineSetting({
    key: 'routing.cbFailureThreshold',
    type: SettingType.Int,
    default: 3,
    min: 1,
    max: 20,
    step: 1,
    unit: 'failures',
    description:
      'How many failures of one provider inside the failure window open its circuit breaker, which takes that provider out of routing until the open duration passes. 1 trips on the first error and drops a provider for a single blip; a high number keeps sending traffic to a provider that is down. 3 is the value routing ran with.',
    group: 'Circuit breaker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  cbFailureWindowMs: defineSetting({
    key: 'routing.cbFailureWindowMs',
    type: SettingType.Int,
    default: 60_000,
    min: 10_000,
    max: 600_000,
    step: 1_000,
    unit: 'ms',
    description:
      'Failures of one provider count toward the breaker threshold only when each lands within this time of the last state change; a longer gap starts the count again at one. A short window forgives slow trickles of errors, a long one trips on failures spread over minutes. 60,000 is 1 minute.',
    group: 'Circuit breaker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  cbOpenDurationMs: defineSetting({
    key: 'routing.cbOpenDurationMs',
    type: SettingType.Int,
    default: 60_000,
    min: 5_000,
    max: 3_600_000,
    step: 1_000,
    unit: 'ms',
    description:
      'How long an open breaker keeps a provider out of routing before it lets one probe through (half open). Too short and a provider that is still down is retried at once; too long and a recovered provider stays unused. A breaker already open keeps counting from when it opened. 60,000 is 1 minute.',
    group: 'Circuit breaker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  plannerTimeoutMs: defineSetting({
    key: 'routing.plannerTimeoutMs',
    type: SettingType.Int,
    default: 15_000,
    min: 2_000,
    max: 60_000,
    step: 500,
    unit: 'ms',
    description:
      'How long the AI route planner waits for the router model to answer one planning call. On a timeout the turn is routed without a plan, so a long wait delays the first token of every planned turn and a short one skips planning on a slow model. 15,000 is 15 seconds.',
    group: 'Route planner',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  plannerMaxAttempts: defineSetting({
    key: 'routing.plannerMaxAttempts',
    type: SettingType.Int,
    default: 2,
    min: 1,
    max: 4,
    step: 1,
    unit: 'attempts',
    description:
      'How many times the AI route planner asks the router model for a plan when the reply is not valid JSON or names a model that is not a candidate. Each extra attempt can add a full planner timeout to the turn. 2 is one retry.',
    group: 'Route planner',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  semanticAnalyzerTimeoutMs: defineSetting({
    key: 'routing.semanticAnalyzerTimeoutMs',
    type: SettingType.Int,
    default: 12_000,
    min: 2_000,
    max: 60_000,
    step: 500,
    unit: 'ms',
    description:
      'How long the semantic intent analyzer waits for the router model to answer one analysis call. On a timeout the turn is routed without an analysis, so a long wait delays the first token and a short one skips the analysis on a slow model. 12,000 is 12 seconds.',
    group: 'Semantic analyzer',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  semanticAnalyzerMaxAttempts: defineSetting({
    key: 'routing.semanticAnalyzerMaxAttempts',
    type: SettingType.Int,
    default: 2,
    min: 1,
    max: 4,
    step: 1,
    unit: 'attempts',
    description:
      'How many times the semantic intent analyzer asks the router model for an analysis when the reply is not valid JSON. A timeout or a network error stops at once and is never retried. 2 is one retry.',
    group: 'Semantic analyzer',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  cloudRouterMaxCandidates: defineSetting({
    key: 'routing.cloudRouterMaxCandidates',
    type: SettingType.Int,
    default: 30,
    min: 5,
    max: 100,
    step: 1,
    unit: 'entries',
    description:
      'How many models the cloud router lists in its prompt when it picks a model for an AUTO turn, balanced across providers. Every name costs router tokens and a long list lowers pick quality; a short one hides connected providers from the router. 30 is the list routing ran with. Never below 5, so a plan-limited turn still has a first pick and three fallbacks.',
    group: 'Route planner',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  // ADR-299 (money panel): the default IS the maximum, so this number can only make the guard stricter. Raising it
  // would let a settings administrator move charged rates without ADMIN_MODELS_MANAGE and its audit trail.
  syncedPriceMaxChangeFactor: defineSetting({
    key: 'routing.syncedPriceMaxChangeFactor',
    type: SettingType.Int,
    default: 20,
    min: 2,
    max: 20,
    step: 1,
    unit: 'count',
    description:
      'The largest factor, up or down, by which the provider price sync may move the stored rate of a model in one run. A listing that moves a rate further is held back as a likely unit error and the model keeps its price. 20 is the value routing ran with and the highest allowed: this number can only be lowered, to make the guard stricter. A real repricing beyond it goes through the audited admin price publish. If the setting cannot be read, the sync writes no price.',
    group: 'Providers',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Refuse,
  }),
  speedThoroughMaxOutputUsdPerMillion: defineSetting({
    key: 'routing.speedThoroughMaxOutputUsdPerMillion',
    type: SettingType.Int,
    default: 75,
    min: 1,
    max: 1_000,
    step: 1,
    unit: 'USD per million output tokens',
    description:
      'The dearest model the Thorough speed mode may pick, as its published price in US dollars per million output tokens. A model above it is left out of the Thorough ranking. 75 is what the model Thorough used before this setting cost.',
    group: 'Speed modes',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  ...fileUnderstandingSettings,
  ...accessClassSettings,
};

// Each price line sits at or below the next one, so no class band can be turned inside out.
const access = accessClassSettings;
const ACCESS_LINES_IN_ORDER = [
  [access.accessStandardFromUsdPerMillion, access.accessPremiumFromUsdPerMillion],
  [access.accessPremiumFromUsdPerMillion, access.accessUltraFromUsdPerMillion],
  [access.accessImagePremiumFromMicroUsd, access.accessImageUltraFromMicroUsd],
  [access.accessVideoPremiumFromMicroUsd, access.accessVideoUltraFromMicroUsd],
  [access.accessAudioPremiumFromMicroUsd, access.accessAudioUltraFromMicroUsd],
  [access.accessSpeechPremiumFromMicroUsd, access.accessSpeechUltraFromMicroUsd],
] as const;

export const routingSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, definitions, {
  relations: ACCESS_LINES_IN_ORDER.map(([lower, upper]) => ({
    left: lower.key,
    operator: SettingRelationOperator.LessOrEqual,
    right: upper.key,
  })),
});
