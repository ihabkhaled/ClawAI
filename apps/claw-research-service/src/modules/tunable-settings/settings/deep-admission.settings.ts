import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research admission';

/** One whole-number setting. Every key falls back to its default, so a blink of the table never stops a start. */
function admissionSetting(input: {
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
 * How a Deep research job is admitted, sized, settled and kept (rule 76, ADR-307). The monthly count and the price
 * are decided by auth-service; these are the research side's own numbers: how big one job is for each job size, how
 * many starts one user may make a day, and the timings of the settlement loop. A size bound is the most a job of
 * that size may do; the platform's per-job admin caps and a plan row can only lower it.
 */
export const deepAdmissionSettings = {
  standardMaxQueries: admissionSetting({
    key: 'research.deepAdmission.standardMaxQueries',
    default: 300,
    min: 5,
    max: 1000,
    unit: 'searches',
    description:
      'The most searches one STANDARD-size Deep research job may send. The platform per-job cap and a plan row can lower it, never raise it. Which plans get STANDARD is a plan setting in auth-service.',
  }),
  standardMaxMinutes: admissionSetting({
    key: 'research.deepAdmission.standardMaxMinutes',
    default: 30,
    min: 1,
    max: 180,
    unit: 'minutes',
    description:
      'The most working time one STANDARD-size Deep research job may use before it ends with what it has found.',
  }),
  largeMaxQueries: admissionSetting({
    key: 'research.deepAdmission.largeMaxQueries',
    default: 600,
    min: 5,
    max: 1000,
    unit: 'searches',
    description:
      'The most searches one LARGE-size Deep research job may send. The platform per-job cap and a plan row can lower it, never raise it.',
  }),
  largeMaxMinutes: admissionSetting({
    key: 'research.deepAdmission.largeMaxMinutes',
    default: 90,
    min: 1,
    max: 180,
    unit: 'minutes',
    description:
      'The most working time one LARGE-size Deep research job may use before it ends with what it has found.',
  }),
  defaultMaxQueries: admissionSetting({
    key: 'research.deepAdmission.defaultMaxQueries',
    default: 150,
    min: 5,
    max: 1000,
    unit: 'searches',
    description:
      'The searches a Deep research job starts with when the person did not name a number: a start from the Deep research page with the field left empty, and every start from chat. The size bound, the platform per-job cap and the plan row still lower it; a person on the page may raise it up to the plan maximum.',
  }),
  defaultMaxPages: admissionSetting({
    key: 'research.deepAdmission.defaultMaxPages',
    default: 100,
    min: 1,
    max: 2000,
    unit: 'pages',
    description:
      'The pages a Deep research job may read when the person did not name a number (the page left as is, and every start from chat). The size bound, the platform per-job cap and the plan row still lower it.',
  }),
  defaultMaxMinutes: admissionSetting({
    key: 'research.deepAdmission.defaultMaxMinutes',
    default: 30,
    min: 1,
    max: 180,
    unit: 'minutes',
    description:
      'The working time a Deep research job may use when the person did not name a number (the page left as is, and every start from chat). The size bound, the platform per-job cap and the plan row still lower it.',
  }),
  startsPerUserPerDay: admissionSetting({
    key: 'research.deepAdmission.startsPerUserPerDay',
    default: 20,
    min: 1,
    max: 200,
    unit: 'count',
    danger: SettingDanger.Dangerous,
    description:
      'How many Deep research jobs one user may start in a UTC day, cancelled and never-run ones included, so start-and-cancel is not free. A start that was refused does not count. Lowering it blocks heavy users sooner.',
  }),
  queuePlacesReservedForPaid: admissionSetting({
    key: 'research.deepAdmission.queuePlacesReservedForPaid',
    default: 3,
    min: 0,
    max: 100,
    unit: 'count',
    danger: SettingDanger.Caution,
    description:
      'How many of the Deep research queue places are kept for paid plans. A Free or trial start is refused once the queue holds the queue cap minus this many; paid plans may use every place. It is always kept below the queue cap, so a Free start can use at least one place.',
  }),
  freeJobPriorityAfterMinutes: admissionSetting({
    key: 'research.deepAdmission.freeJobPriorityAfterMinutes',
    default: 30,
    min: 1,
    max: 1440,
    unit: 'minutes',
    danger: SettingDanger.Caution,
    description:
      'Paid-plan Deep research jobs run before Free ones. A Free job that has waited longer than this many minutes counts as paid and takes its turn by age, so it can never wait forever. The place in line shown to the person follows the same order.',
  }),
  retentionDays: admissionSetting({
    key: 'research.deepAdmission.retentionDays',
    default: 90,
    min: 7,
    max: 365,
    unit: 'days',
    danger: SettingDanger.Dangerous,
    description:
      'How long the text of a finished Deep research job, its sources and its report are kept before they are deleted for good. The cost and price record of the job stays, without any text. A job that is still owed a settlement with the billing service is not touched. The job text is personal data: raise this only with a privacy reason.',
  }),
  allowanceTimeoutMs: admissionSetting({
    key: 'research.deepAdmission.allowanceTimeoutMs',
    default: 5000,
    min: 500,
    max: 30_000,
    unit: 'ms',
    description:
      'How long one call to the billing service (admit or settle) may take. A start that gets no answer is refused and the user is told to try again shortly; a settlement that gets no answer is retried.',
  }),
  settlementRetrySeconds: admissionSetting({
    key: 'research.deepAdmission.settlementRetrySeconds',
    default: 60,
    min: 10,
    max: 3600,
    unit: 'seconds',
    description:
      'How often finished jobs that are still owed a settlement with the billing service are tried again, until the service answers. A long outage delays the settlement; it never loses or doubles it.',
  }),
  settlementBatch: admissionSetting({
    key: 'research.deepAdmission.settlementBatch',
    default: 25,
    min: 1,
    max: 200,
    unit: 'count',
    description:
      'How many owed settlements one retry round sends. The rest wait for the next round.',
  }),
  admissionStaleSeconds: admissionSetting({
    key: 'research.deepAdmission.admissionStaleSeconds',
    default: 300,
    min: 60,
    max: 86_400,
    unit: 'seconds',
    description:
      'A start that was written down but never finished (the process died, or the billing service did not answer) is released at the billing service and removed after this long. Until then a repeat of the same request waits; pressing Start again makes a new request.',
  }),
  pendingWaitMs: admissionSetting({
    key: 'research.deepAdmission.pendingWaitMs',
    default: 8000,
    min: 0,
    max: 30_000,
    unit: 'ms',
    description:
      'When a start is repeated with the same request key while the first press is still being admitted, the repeat waits up to this long for the first one and then answers with the same job. After that it answers "try again". 0 answers "try again" at once.',
  }),
};
