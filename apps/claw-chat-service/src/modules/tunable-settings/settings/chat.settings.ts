import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number chat-service owns (rule 76, ADR-295; shape of ADR-297). A default here is the value the
 * code used before the key became a setting, so the first deploy changes nothing. Bounds come from the real limit
 * of each number, not from the default plus a margin. Every key fails to its default: none of them moves money
 * or refuses a turn when the registry cannot be read, and a chat that stops because a settings table blinked
 * would be a worse outage than the number it guards. The per-user generation cap is dangerous (too low locks
 * a user out of Compare, too high lifts the abuse bound); the other keys are caution or harmless.
 */
export const chatSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  generationConcurrencyMaxPerUser: defineSetting({
    key: 'chat.generationConcurrencyMaxPerUser',
    type: SettingType.Int,
    default: 10,
    min: 1,
    max: 50,
    step: 1,
    unit: 'calls',
    description:
      'Most AI generation calls one signed-in user may have running at the same time, across every chat mode. A Compare, Consensus or Escalation run fans out several calls for one action, so a value that is too low refuses a legitimate run ("too many AI replies in progress"); a value that is too high lets one careless or compromised account hold many provider calls at once. Read on every call.',
    group: 'Generation',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  generationConcurrencySlotTtlMs: defineSetting({
    key: 'chat.generationConcurrencySlotTtlMs',
    type: SettingType.Int,
    default: 600_000,
    min: 60_000,
    max: 1_800_000,
    step: 60_000,
    unit: 'ms',
    description:
      'How long a generation slot lasts if its call never gives it back (a replica that died mid-call). A call releases its own slot when it ends; this only decides when a leaked slot stops counting against the user. Shorter than the longest real generation and a slow answer loses its slot mid-call; longer and a leaked slot keeps a user near the cap. 600,000 is 10 minutes.',
    group: 'Generation',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  webSearchesPerAnswer: defineSetting({
    key: 'chat.webSearchesPerAnswer',
    type: SettingType.Int,
    default: 4,
    min: 1,
    max: 20,
    step: 1,
    unit: 'searches',
    description:
      'Most web searches a model may run for one answer inside a tool loop, however many turns it takes. Each search is sent to a search provider, so a higher number costs more and widens what a hostile page could make a model look up.',
    group: 'Research',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  webFetchesPerAnswer: defineSetting({
    key: 'chat.webFetchesPerAnswer',
    type: SettingType.Int,
    default: 8,
    min: 1,
    max: 30,
    step: 1,
    unit: 'pages',
    description:
      'Most web pages a model may read for one answer inside a tool loop, however many turns it takes. Every page is fetched through the research service and read as untrusted text.',
    group: 'Research',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  mediaToolTurnBudget: defineSetting({
    key: 'chat.mediaToolTurnBudget',
    type: SettingType.Int,
    default: 3,
    min: 1,
    max: 10,
    step: 1,
    unit: 'generations',
    description:
      'Most images, videos or audio clips a model may start for one user message, shared by every Compare lane of that message. Each one is a paid generation, so a higher number lets one message spend more.',
    group: 'Media',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  maxPromptTemplatesPerUser: defineSetting({
    key: 'chat.maxPromptTemplatesPerUser',
    type: SettingType.Int,
    default: 200,
    min: 10,
    max: 2000,
    step: 10,
    unit: 'prompts',
    description:
      'Most saved prompts one user may keep in the prompt library. Saving one more is refused with "prompt library full". Lowering it never deletes a prompt a user already has; it only stops new saves until they are under the number.',
    group: 'Prompt library',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  runtimeV2TransientProviderRetries: defineSetting({
    key: 'chat.runtimeV2TransientProviderRetries',
    type: SettingType.Int,
    default: 3,
    min: 0,
    max: 6,
    step: 1,
    unit: 'retries',
    description:
      'How many times a coding-agent run repeats a model turn after the provider answered with a failure that says nothing about the request (408, 429, 500, 502, 503, 504). 0 ends the run on the first such failure. Each retry waits 0.5 s, then 2 s, then 5 s for every further one, and each successful retry is a paid call.',
    group: 'Coding agent',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  runtimeV2EmptyResponseRetries: defineSetting({
    key: 'chat.runtimeV2EmptyResponseRetries',
    type: SettingType.Int,
    default: 2,
    min: 0,
    max: 4,
    step: 1,
    unit: 'retries',
    description:
      'How many times a coding-agent run asks the model again when a turn comes back completely empty. 0 ends the run on the first empty reply, discarding the work already done. Each retry is a paid call.',
    group: 'Coding agent',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
});
