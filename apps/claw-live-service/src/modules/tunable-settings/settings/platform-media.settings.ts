import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/**
 * Every limit and switch of the platform audio/video hand-back (rule 76). The defaults are the owner's
 * short-and-small ones (2026-12-22); the switch is ON by default.
 */
const GROUP = 'Platform audio and video';
// invariant(unit): bytes in a binary megabyte
const MB = 1_048_576;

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

export const platformMediaSettings = defineRegistry('platform-media', {
  enabled: switchSetting({
    key: 'platform-media.enabled',
    unit: 'on/off',
    description:
      'Hand back the audio or video of a public platform link such as YouTube. Off refuses every request at once.',
  }),
  mp3Enabled: switchSetting({
    key: 'platform-media.mp3Enabled',
    unit: 'on/off',
    description: 'Offer MP3 audio from a platform link.',
  }),
  m4aEnabled: switchSetting({
    key: 'platform-media.m4aEnabled',
    unit: 'on/off',
    description: 'Offer M4A audio from a platform link.',
  }),
  mp4Enabled: switchSetting({
    key: 'platform-media.mp4Enabled',
    unit: 'on/off',
    description: 'Offer MP4 video from a platform link.',
  }),
  maxVideoSeconds: intSetting({
    key: 'platform-media.maxVideoSeconds',
    unit: 'seconds',
    default: 60,
    min: 5,
    max: 1800,
    description:
      'Longest video handed back as MP4. A longer one is refused with this number, never cut.',
  }),
  maxAudioSeconds: intSetting({
    key: 'platform-media.maxAudioSeconds',
    unit: 'seconds',
    default: 300,
    min: 5,
    max: 1800,
    description:
      'Longest source handed back as audio. A longer one is refused with this number, never cut.',
  }),
  maxVideoBytes: intSetting({
    key: 'platform-media.maxVideoBytes',
    unit: 'bytes',
    default: 25 * MB,
    min: MB,
    max: 50 * MB,
    description: 'Largest MP4 handed back.',
  }),
  maxAudioBytes: intSetting({
    key: 'platform-media.maxAudioBytes',
    unit: 'bytes',
    default: 15 * MB,
    min: MB,
    max: 50 * MB,
    description: 'Largest audio file handed back.',
  }),
  maxVideoHeight: intSetting({
    key: 'platform-media.maxVideoHeight',
    unit: 'pixels',
    default: 720,
    min: 144,
    max: 1080,
    description:
      'Tallest MP4 picture. A taller one is scaled down; a smaller one is never enlarged.',
  }),
  concurrency: intSetting({
    key: 'platform-media.concurrency',
    unit: 'jobs',
    default: 1,
    min: 1,
    max: 4,
    description:
      'Downloads running at once on one server copy. A further request is told to try again shortly.',
  }),
  timeoutMs: intSetting({
    key: 'platform-media.timeoutMs',
    unit: 'ms',
    default: 120_000,
    min: 10_000,
    max: 170_000,
    description: 'Longest time to download and convert one link.',
  }),
  perUserPerDay: intSetting({
    key: 'platform-media.perUserPerDay',
    unit: 'requests',
    default: 20,
    min: 0,
    max: 500,
    description:
      'Platform downloads one user may start in a UTC day. The count is shared with the links chat analyses.',
  }),
});
