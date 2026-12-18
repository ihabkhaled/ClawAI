import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research worker';

/** One whole-number worker setting. Every key falls back to its default, so a blink of the table never stops a job. */
function workerSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
  danger?: SettingDanger;
  appliesAt?: SettingAppliesAt;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: input.appliesAt ?? SettingAppliesAt.Live,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * The limits of the deep research worker container (rule 76, plan 6.5). The container holds 1 CPU and 2 GB, so the
 * defaults are one job at a time and a memory pause at three quarters of the container. Each default equals what the
 * code did before the key existed, except `memoryPauseMb`, which is new and only delays a slice.
 */
export const deepWorkerSettings = {
  jobsAtOnce: workerSetting({
    key: 'research.deepWorker.jobsAtOnce',
    default: 1,
    min: 1,
    max: 5,
    unit: 'jobs',
    danger: SettingDanger.Dangerous,
    description:
      'How many deep research jobs one worker container runs at the same time. The container has 1 CPU and 2 GB, so 1 is the safe start; every extra job shares that CPU and memory and slows the others. The platform-wide limit on the research jobs settings screen still applies on top (the lower of the two wins). Applies at the next tick (5 seconds).',
  }),
  fetchesPerJob: workerSetting({
    key: 'research.deepWorker.fetchesPerJob',
    default: 6,
    min: 1,
    max: 12,
    unit: 'pages',
    description:
      'How many pages one job may be reading at the same moment. Higher finishes a slice sooner and uses more CPU, memory and network at once. 6 is what background research always used.',
  }),
  fetchesTotal: workerSetting({
    key: 'research.deepWorker.fetchesTotal',
    default: 6,
    min: 1,
    max: 24,
    unit: 'pages',
    description:
      'How many pages the whole worker may be reading at the same moment, over all its jobs. With one job at a time it never binds; with more jobs it stops them from adding up to more than the container can carry.',
  }),
  headlessPageSharePercent: workerSetting({
    key: 'research.deepWorker.headlessPageSharePercent',
    default: 10,
    min: 0,
    max: 100,
    unit: '%',
    description:
      'Of the pages one slice reads, the share that may be tried with the headless browser (the slowest and most expensive way to read a page). 100 leaves it unlimited, as it always was; 0 never uses it for background research. A page that is not allowed the browser is still read the normal ways.',
  }),
  memoryPauseMb: workerSetting({
    key: 'research.deepWorker.memoryPauseMb',
    default: 1536,
    min: 256,
    max: 16_384,
    unit: 'MB',
    description:
      'Memory (resident size of the worker process) above which the worker starts no new job and gives a job back to wait instead of starting its next slice. Set it below the container limit (2 GB) so a busy worker slows down instead of being killed. Lower waits sooner.',
  }),
  loadPausePercent: workerSetting({
    key: 'research.deepWorker.loadPausePercent',
    default: 150,
    min: 50,
    max: 1000,
    unit: '%',
    description:
      'Host load (the one-minute load average, as a percent of the cores of the whole host, not the CPU limit of the worker container: 100 = every core busy) above which the worker starts no new job and gives a job back to wait instead of starting its next slice. A busy host slows deep research down; nothing fails. 1000 turns the pause off in practice.',
  }),
  loadWaitMs: workerSetting({
    key: 'research.deepWorker.loadWaitMs',
    default: 15_000,
    min: 1000,
    max: 300_000,
    unit: 'ms',
    description:
      'How long a job waits before it is tried again after the worker paused it because the host was too busy.',
  }),
  bandwidthKbPerSecPerJob: workerSetting({
    key: 'research.deepWorker.bandwidthKbPerSecPerJob',
    default: 4096,
    min: 0,
    max: 1_000_000,
    unit: 'KB/s',
    description:
      'The most page data one deep research job may download per second, on average. After a batch of pages that came in faster, the job waits the difference before the next batch, so the job slows down and never fails. 0 means no limit.',
  }),
  perSiteConcurrency: workerSetting({
    key: 'research.deepWorker.perSiteConcurrency',
    default: 2,
    min: 1,
    max: 6,
    unit: 'pages',
    description:
      'How many pages of the SAME website the worker may be reading at the same moment, over all its jobs. Lower is kinder to small sites; higher finishes a slice sooner when many pages come from one site.',
  }),
  perSiteDelayMs: workerSetting({
    key: 'research.deepWorker.perSiteDelayMs',
    default: 500,
    min: 0,
    max: 30_000,
    unit: 'ms',
    description:
      'The least time between the starts of two page reads on the SAME website, over all the worker’s jobs. A page that has to wait is only delayed, never dropped. 0 turns the delay off.',
  }),
  memoryWaitMs: workerSetting({
    key: 'research.deepWorker.memoryWaitMs',
    default: 15_000,
    min: 1000,
    max: 300_000,
    unit: 'ms',
    description:
      'How long a job waits before it is tried again after the worker paused it for memory.',
  }),
  tickMs: workerSetting({
    key: 'research.deepWorker.tickMs',
    default: 5000,
    min: 1000,
    max: 60_000,
    unit: 'ms',
    description:
      'How often the worker looks for a due job. Lower starts queued jobs sooner and asks the database more often.',
  }),
  leaseMs: workerSetting({
    key: 'research.deepWorker.leaseMs',
    default: 120_000,
    min: 30_000,
    max: 600_000,
    unit: 'ms',
    danger: SettingDanger.Dangerous,
    description:
      'How long a job stays owned by a worker without a sign of life. It must outlast the longest wait between two saves of one job; too short and a healthy job is taken over by another worker, too long and a dead worker holds its job. A clean deploy gives jobs back at once, whatever this is.',
  }),
  sweepIntervalMs: workerSetting({
    key: 'research.deepWorker.sweepIntervalMs',
    default: 3_600_000,
    min: 60_000,
    max: 86_400_000,
    unit: 'ms',
    description: 'How often the worker deletes finished jobs older than the retention period.',
  }),
  backoffBaseMs: workerSetting({
    key: 'research.deepWorker.backoffBaseMs',
    default: 30_000,
    min: 5000,
    max: 300_000,
    unit: 'ms',
    description:
      'The first wait before a job is tried again after a failed slice. The wait doubles with every failure in a row, up to the longest wait.',
  }),
  backoffMaxMs: workerSetting({
    key: 'research.deepWorker.backoffMaxMs',
    default: 600_000,
    min: 60_000,
    max: 3_600_000,
    unit: 'ms',
    description: 'The longest wait before a job is tried again after repeated failures.',
  }),
} as const;
