import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and switch of file delivery (rule 76). 15 MB is the malware scan ceiling, so no maximum is above it. */
const GROUP = 'File delivery';

function intSetting(input: {
  key: string;
  unit: string;
  default: number;
  min: number;
  max: number;
  description: string;
}): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

function switchSetting(input: {
  key: string;
  unit: string;
  description: string;
}): SettingDefinition<SettingType.Bool> {
  return defineSetting({
    key: input.key,
    type: SettingType.Bool,
    default: true,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

export const DELIVERY_SETTINGS = {
  emailEnabled: switchSetting({
    key: 'delivery.email_enabled',
    unit: 'on/off',
    description:
      'Let a user send a file to their own email address. The user always confirms first.',
  }),
  driveEnabled: switchSetting({
    key: 'delivery.drive_enabled',
    unit: 'on/off',
    description:
      'Let a user save a file to their own Google Drive. The user always confirms first.',
  }),
  platformMediaEnabled: switchSetting({
    key: 'delivery.platform_media_enabled',
    unit: 'on/off',
    description:
      'Let a user send audio or video that came from a media platform, and files made from it, to their own email or Drive. The copy says it is for their own use only.',
  }),
  emailMaxBytes: intSetting({
    key: 'delivery.email_max_bytes',
    unit: 'bytes',
    default: 10_000_000,
    min: 1,
    max: 15_000_000,
    description: 'Largest file sent by email.',
  }),
  driveMaxBytes: intSetting({
    key: 'delivery.drive_max_bytes',
    unit: 'bytes',
    default: 15_000_000,
    min: 1,
    max: 15_000_000,
    description: 'Largest file saved to Google Drive.',
  }),
  maxPerHour: intSetting({
    key: 'delivery.max_per_hour',
    unit: 'requests',
    default: 10,
    min: 1,
    max: 500,
    description: 'Files one user may send in an hour, failed attempts included.',
  }),
  maxPerDay: intSetting({
    key: 'delivery.max_per_day',
    unit: 'requests',
    default: 30,
    min: 1,
    max: 5000,
    description: 'Files one user may send in a day, failed attempts included.',
  }),
  confirmTtlSeconds: intSetting({
    key: 'delivery.confirm_ttl_seconds',
    unit: 'seconds',
    default: 600,
    min: 30,
    max: 3600,
    description: 'How long a delivery waits for the user to confirm it.',
  }),
  timeoutSeconds: intSetting({
    key: 'delivery.timeout_seconds',
    unit: 'seconds',
    default: 60,
    min: 5,
    max: 300,
    description: 'Time limit of one file read, one Drive upload or one email.',
  }),
};

export const deliverySettingsRegistry = defineRegistry('delivery', DELIVERY_SETTINGS);
