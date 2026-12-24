import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Video composing';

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
 * What file-service decides about a render of a storyboard or an assembly of clips. The limits of the
 * job itself are `convert.motion.*` and `convert.assemble.*`. Spread into `fileSettingsRegistry`; the
 * admin texts of every locale are in claw-frontend, `registry-setting-text/`.
 */
export const fileComposeSettings = {
  composeEnabled: defineSetting({
    key: 'file.compose.enabled',
    type: SettingType.Bool,
    default: false,
    unit: 'on/off',
    description:
      'Let the platform render storyboards and assemble clips into a video through the convert worker. Off refuses every render with "engine unavailable"; nothing else changes.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  composeMaxConcurrent: count(
    'file.compose.maxConcurrent',
    'renders',
    [1, 1, 2],
    'How many renders this service works on at once, for all users together. The worker does one media job at a time on the small server, so more than 1 only queues inside the worker. Further renders wait for their turn.',
  ),
  composeMaxConcurrentPerUser: count(
    'file.compose.maxConcurrentPerUser',
    'renders',
    [1, 1, 3],
    'How many renders one user may have running at once. Further ones of that user wait, and other users go before them.',
  ),
  composeMaxWaiting: count(
    'file.compose.maxWaiting',
    'renders',
    [20, 0, 200],
    'How many renders may wait for their turn, for all users together. The next one is answered "busy" at once.',
  ),
  composeMaxWaitMs: count(
    'file.compose.maxWaitMs',
    'ms',
    [600_000, 0, 1_800_000],
    'How long a render waits for its turn before it is answered "busy". 0 answers "busy" at once. 600,000 is 10 minutes.',
  ),
  composeYieldToShortMs: count(
    'file.compose.yieldToShortMs',
    'ms',
    [30_000, 0, 120_000],
    'How long a render that has its turn still waits for short file conversions to finish before it starts, so a quick conversion is not held behind a long render. 0 never waits. 30,000 is 30 seconds.',
  ),
  composeYieldPollMs: count(
    'file.compose.yieldPollMs',
    'ms',
    [500, 100, 5_000],
    'How often a render that waits for short file conversions looks at whether they are still running.',
  ),
} as const;
