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
 * Every admin-tunable number auth-service owns (rule 76, ADR-295). A default here is the value the code
 * used before the key became a setting, so the first deploy changes nothing. Bounds come from the real
 * limit of each number, not from the default plus a margin. All four fail to their default when the
 * registry has never been readable: none of them moves money, quota or an entitlement.
 */
export const authSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  refreshReuseGraceMs: defineSetting({
    key: 'auth.refreshReuseGraceMs',
    type: SettingType.Int,
    default: 30_000,
    min: 0,
    max: 300_000,
    step: 1_000,
    unit: 'ms',
    description:
      'How long after use a refresh token may be presented again and get a sibling token instead of revoking its family. Covers two tabs refreshing together; a replay after it is treated as theft. 0 turns the grace off.',
    group: 'Sessions',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  sessionOnlyRefreshTtlSeconds: defineSetting({
    key: 'auth.sessionOnlyRefreshTtlSeconds',
    type: SettingType.DurationS,
    default: 43_200,
    min: 3_600,
    max: 2_592_000,
    step: 3_600,
    unit: 'seconds',
    description:
      'Refresh-token lifetime when "Remember me" is off. Each refresh starts it again. With "Remember me" on, the lifetime is JWT_REFRESH_EXPIRY.',
    group: 'Sessions',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  pushMaxSubscriptionsPerUser: defineSetting({
    key: 'auth.pushMaxSubscriptionsPerUser',
    type: SettingType.Int,
    default: 10,
    min: 1,
    max: 50,
    step: 1,
    unit: 'browsers',
    description:
      'Most browsers one account may have subscribed to Web Push at once. A new browser past it is refused; an already-known one is never refused.',
    group: 'Notifications',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  githubReadTimeoutMs: defineSetting({
    key: 'auth.githubReadTimeoutMs',
    type: SettingType.Int,
    default: 8_000,
    min: 1_000,
    max: 60_000,
    step: 500,
    unit: 'ms',
    description:
      'How long the admin deployment page waits for GitHub when it reads the progress of a rollout (runs and jobs). A slow read shows no progress; it never blocks a deploy.',
    group: 'Deployment',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
});
