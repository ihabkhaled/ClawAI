import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Every limit and switch of the file generation queue (rules/76). */
const GROUP = 'File generation';

function int(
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
    unit,
    description,
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

export const FILE_GENERATION_SETTINGS = {
  maxConcurrentJobs: int(
    'filegen.maxConcurrentJobs',
    'jobs',
    [2, 1, 16],
    'How many files one file generation instance builds at the same time. Other files wait in the queue.',
  ),
  maxActiveJobsPerUser: int(
    'filegen.maxActiveJobsPerUser',
    'jobs',
    [5, 1, 100],
    'How many files one user may have waiting or being built at once. Above it a new export, rebuild or retry is refused; a file the chat already wrote still waits its turn.',
  ),
  maxJobSeconds: int(
    'filegen.maxJobSeconds',
    's',
    [120, 10, 900],
    'How long one file may take to build before it is stopped and marked as failed. Saving it has its own limit.',
  ),
  storeAttemptSeconds: int(
    'filegen.storeAttemptSeconds',
    's',
    [120, 10, 600],
    'How long one try to save a finished file waits for an answer. Keep it above the 90 seconds the file service may wait for memory or for its virus scanner.',
  ),
  storeWaitSeconds: int(
    'filegen.storeWaitSeconds',
    's',
    [300, 10, 1800],
    'How long saving a finished file may take in all, tries included, before the file is marked as failed. It covers a restart of the file service.',
  ),
  storeRetrySeconds: int(
    'filegen.storeRetrySeconds',
    's',
    [3, 1, 60],
    'How long to wait before a finished file that could not be saved is sent again. The file service keeps one copy however often it is sent.',
  ),
  stuckJobGraceSeconds: int(
    'filegen.stuckJobGraceSeconds',
    's',
    [30, 5, 600],
    'How long after its own time limit a job counts as abandoned and is started again, so a working server ends it first.',
  ),
  maxJobAttempts: int(
    'filegen.maxJobAttempts',
    'attempts',
    [2, 1, 5],
    'How many times a job interrupted by a restart or a crash is started before it is marked as failed.',
  ),
  maxRetries: int(
    'filegen.maxRetries',
    'retries',
    [3, 0, 20],
    'How many times a user may press Retry on one failed file.',
  ),
  maxQueueMinutes: int(
    'filegen.maxQueueMinutes',
    'min',
    [15, 1, 1440],
    'How long a file may wait in the queue before it is marked as failed.',
  ),
  queuePollSeconds: int(
    'filegen.queuePollSeconds',
    's',
    [5, 1, 60],
    'How often the queue looks for waiting and stuck jobs.',
  ),
  assetTtlMinutes: int(
    'filegen.assetTtlMinutes',
    'min',
    [60, 5, 10_080],
    'How long a generated file can be downloaded before its bytes are deleted.',
  ),
  verifyOutput: defineSetting({
    key: 'filegen.verifyOutput',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Reopen every generated file before reporting success. A file that does not open is reported as failed.',
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
};

export const fileGenerationSettingsRegistry = defineRegistry('filegen', FILE_GENERATION_SETTINGS);
