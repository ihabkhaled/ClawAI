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
 * Every admin-tunable number thread-generation-service owns (rule 76, ADR-295, ADR-300). A default here is the
 * value the code used before the key became a setting, so the first deploy changes nothing. The bounds come from
 * the real limits of the worker, not from the default plus a margin: the service runs 6 jobs per replica
 * (`GENERATION_REPLICA_CONCURRENCY`) and the effective cap is `min(setting, floor(6 / 2))` (see
 * `effectiveOwnerMaxRunning`), so 3 is the ceiling a replica's prefetch can serve to one user while another user
 * still gets half of it.
 */
export const threadGenerationSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  ownerMaxRunning: defineSetting({
    key: 'thread-generation.ownerMaxRunning',
    type: SettingType.Int,
    default: 2,
    min: 1,
    max: 3,
    step: 1,
    unit: 'generations',
    description:
      "Most Thread generation jobs one user can have running at once. The rest of that user's jobs wait, so the worker slots stay free for other users. A higher value finishes one user's batch faster and leaves less for everyone else; a lower one never stops a job that is already running, it only makes that user's new jobs wait. Never more than half of a replica's slots (3).",
    group: 'Generation',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
});
