import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research worker';

/** One whole-number job-run setting. Each key falls back to its default, so a blink of the table never stops a job. */
function jobSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
  danger?: SettingDanger;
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
    appliesAt: SettingAppliesAt.Live,
    danger: input.danger ?? SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * How a background research job paces, retries and gives up, and how it builds follow-up searches (rule 76).
 * Each default is the number `deep-research.constants.ts` held before the key existed, so the deploy changes
 * nothing. The bounds that stay in code (the job size ceilings) are not here.
 */
export const deepJobSettings = {
  failuresBeforeBackoff: jobSetting({
    key: 'research.deepJob.failuresBeforeBackoff',
    default: 3,
    min: 1,
    max: 20,
    unit: 'failures',
    description:
      'How many searches in a row may fail before a job pauses and tries again later; the pause grows with every further failure. Lower backs off sooner when search engines struggle. 3 is what background research always used.',
  }),
  maxConsecutiveFailures: jobSetting({
    key: 'research.deepJob.maxConsecutiveFailures',
    default: 12,
    min: 3,
    max: 100,
    unit: 'failures',
    description:
      'How many searches in a row may fail before the job ends with what it has because the search providers stopped answering. Never lower than the back-off count. 12 is what background research always used.',
  }),
  maxResumes: jobSetting({
    key: 'research.deepJob.maxResumes',
    default: 5,
    min: 0,
    max: 50,
    unit: 'count',
    description:
      'How many times a job may be picked up again after the worker holding it died or restarted; past this it ends with what it has. 5 is what background research always used.',
  }),
  maxDryQueries: jobSetting({
    key: 'research.deepJob.maxDryQueries',
    default: 20,
    min: 3,
    max: 200,
    unit: 'searches',
    description:
      'How many searches in a row may return only sources the job already has before it counts as saturated and ends. Lower saves search credit; higher keeps digging. 20 is what background research always used.',
  }),
  planRetryMs: jobSetting({
    key: 'research.deepJob.planRetryMs',
    default: 60_000,
    min: 5000,
    max: 600_000,
    unit: 'ms',
    description:
      "How long a job waits before trying again when the account service cannot say what the owner's plan is. 60 seconds is what background research always used.",
  }),
  pagesPhaseMs: jobSetting({
    key: 'research.deepJob.pagesPhaseMs',
    default: 30_000,
    min: 5000,
    max: 300_000,
    unit: 'ms',
    description:
      'The longest one slice spends reading pages before it saves what it has and moves on. 30 seconds is what background research always used.',
  }),
  termMinHosts: jobSetting({
    key: 'research.deepJob.termMinHosts',
    default: 2,
    min: 1,
    max: 10,
    unit: 'sites',
    description:
      'A word becomes a follow-up search only when titles of at least this many different websites share it. Higher gives fewer, safer follow-ups. 2 is what background research always used.',
  }),
  sliceQueries: jobSetting({
    key: 'research.deepJob.sliceQueries',
    default: 5,
    min: 1,
    max: 20,
    unit: 'searches',
    description:
      'How many searches one slice sends before it reads pages and saves; it also sets how the page budget is spread over the slices ahead. 5 is what background research always used.',
  }),
  derivedPerRefill: jobSetting({
    key: 'research.deepJob.derivedPerRefill',
    default: 8,
    min: 0,
    max: 50,
    unit: 'searches',
    description:
      'How many follow-up searches built from shared title words the job adds each time its queue runs low. 8 is what background research always used.',
  }),
  sitePerRefill: jobSetting({
    key: 'research.deepJob.sitePerRefill',
    default: 4,
    min: 0,
    max: 50,
    unit: 'searches',
    description:
      'How many searches limited to one good website the job adds each time its queue runs low. 0 turns them off. 4 is what background research always used.',
  }),
  jobTtlHours: jobSetting({
    key: 'research.deepJob.jobTtlHours',
    default: 24,
    min: 1,
    max: 168,
    unit: 'hours',
    danger: SettingDanger.Dangerous,
    description:
      'How long after it starts a job may run before it ends with what it has. A job also stops at its own time limit, so this mostly matters for jobs that wait long in the queue or in back-off. Applies to jobs started after the change. 24 hours is what background research always used.',
  }),
  jobListLimit: jobSetting({
    key: 'research.deepJob.jobListLimit',
    default: 20,
    min: 5,
    max: 100,
    unit: 'jobs',
    description:
      "How many of a person's newest jobs the plain job list returns (the paged list is not affected). 20 is what the list always returned.",
  }),
  sourcesShownLimit: jobSetting({
    key: 'research.deepJob.sourcesShownLimit',
    default: 600,
    min: 50,
    max: 5000,
    unit: 'sources',
    description:
      'The most sources the job detail page lists (a view limit; the job itself may hold more). Higher makes the page heavier to open. 600 is what the page always showed.',
  }),
  budgetDecisionHours: jobSetting({
    key: 'research.deepJob.budgetDecisionHours',
    default: 24,
    min: 1,
    max: 168,
    unit: 'hours',
    danger: SettingDanger.Dangerous,
    description:
      'How long a job that used up its accepted limit waits for its owner to add money, finish or cancel. With no answer in time the report is written from what was found and the unused money goes back. Applies to pauses that start after the change.',
  }),
} as const;

/**
 * An owner pausing their own job. Off by default. The longest pause times the pauses per job bounds how long a job
 * can be held open.
 */
export const deepOwnerPauseSettings = {
  ownerPauseEnabled: defineSetting({
    key: 'research.deepJob.ownerPauseEnabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'When on, the owner of a job with an accepted limit can pause it and resume it. A paused job sends no searches and takes no worker, and pausing never changes what is charged. Turning it off stops new pauses; paused jobs can still be resumed. Off by default.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  ownerPauseMaxHours: jobSetting({
    key: 'research.deepJob.ownerPauseMaxHours',
    default: 24,
    min: 1,
    max: 168,
    unit: 'hours',
    danger: SettingDanger.Dangerous,
    description:
      'How long one owner pause may last. When it passes, the report is written from what was found, exactly as with Finish now. Applies to pauses that start after the change.',
  }),
  ownerPausesPerJob: jobSetting({
    key: 'research.deepJob.ownerPausesPerJob',
    default: 3,
    min: 1,
    max: 10,
    unit: 'count',
    description:
      'The most times an owner may pause one job. Together with the longest pause it bounds how long a job can be held open.',
  }),
} as const;
