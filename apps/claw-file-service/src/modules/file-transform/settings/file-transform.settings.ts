import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'File conversion requests';

function count(
  key: string,
  unit: string,
  [value, min, max]: readonly [number, number, number],
  description: string,
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key,
    type: SettingType.Int,
    default: value,
    min,
    max,
    step: 1,
    unit,
    description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * What file-service decides about a conversion or edit asked from chat (rule 76). The limits of the
 * job itself are `convert.*`. Spread into `fileSettingsRegistry`; the admin texts of every locale
 * are in claw-frontend, `registry-setting-text/file-transform.ts`.
 */
export const fileTransformSettings = {
  transformMaxFormats: count(
    'file.transform.maxFormats',
    'formats',
    [4, 1, 8],
    'How many output formats one request may ask for. Each one is made as its own job and takes its own daily file slot. More than this is refused with the number.',
  ),
  transformMaxConcurrent: count(
    'file.transform.maxConcurrent',
    'requests',
    [8, 1, 32],
    'How many conversion requests this service works on at once, for all users together. Further ones wait for their turn, first come first served, and take no daily slot while they wait.',
  ),
  transformMaxConcurrentPerUser: count(
    'file.transform.maxConcurrentPerUser',
    'requests',
    [2, 1, 10],
    'How many conversion requests one user may have running at once, so one account cannot take every place. Further ones of that user wait, and other users go before them.',
  ),
  // The sum of every wait of one file stays below `chat.fileTurnMaxWaitMs` (docs/04-backend/service-guide-file.md).
  transformMaxWaitMs: count(
    'file.transform.maxWaitMs',
    'ms',
    [60_000, 0, 180_000],
    'How long a conversion request waits for its turn before the user is told the service is busy. The wait, the conversion and its checks must together stay below the 9 minutes a chat answer waits for its files. 0 answers "busy" at once. 60,000 is 1 minute.',
  ),
  transformMaxWaiting: count(
    'file.transform.maxWaiting',
    'requests',
    [60, 0, 500],
    'How many conversion requests may wait for their turn, for all users together. The next one is answered "busy" at once.',
  ),
  transformMaxWaitingPerUser: count(
    'file.transform.maxWaitingPerUser',
    'requests',
    [4, 0, 50],
    'How many conversion requests of one user may wait for their turn, so one account cannot fill the line. The next one is answered "busy" at once.',
  ),
  transformReplayMinutes: count(
    'file.transform.replayMinutes',
    'minutes',
    [60, 5, 1440],
    'How long the answer of a finished conversion is kept, so a repeated delivery of the same request gets the same files instead of making and counting them twice.',
  ),
  transformPlatformSourcesEnabled: defineSetting({
    key: 'file.transform.platformSourcesEnabled',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Let users convert or edit audio and video that was fetched from a media platform such as YouTube. The new file keeps the mark of its origin. Off refuses these sources; other files are not affected.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
} as const;
