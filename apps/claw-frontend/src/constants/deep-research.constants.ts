import { DeepResearchDateScope, DeepResearchLanguageScope } from '@claw/shared-types';

import {
  DeepResearchDisclosureCategory,
  DeepResearchAvailability,
  DeepResearchJobStatus,
  DeepResearchPauseReason,
  DeepResearchPlanField,
  DeepResearchRefusal,
  DeepResearchReportStatus,
  DeepResearchSettingField,
  DeepResearchStopReason,
} from '@/enums/deep-research.enum';
import type { DeepResearchFormDraft, DeepResearchScopeDraft } from '@/types/deep-research.types';

export const DEEP_RESEARCH_POLL_MS = 4000;
/** invariant(math): a waiting job changes rarely, so it is asked about slowly. */
export const DEEP_RESEARCH_PAUSED_POLL_MS = 30_000;
/** invariant(math): how long past its decision deadline a waiting job is still asked about. */
export const DEEP_RESEARCH_PAUSE_SLACK_MS = 60 * 60 * 1000;
/** invariant(math): no job is asked about this long after it was created, whatever deadline is sent: polling must end. Seven days holds several day-long pauses. */
export const DEEP_RESEARCH_POLL_CEILING_MS = 7 * 24 * 60 * 60 * 1000;
/** The report is started just after a job ends, so keep asking this long for it to appear. */
export const DEEP_RESEARCH_REPORT_START_WINDOW_MS = 60_000;
export const DEEP_RESEARCH_ELIGIBILITY_STALE_MS = 5 * 60 * 1000;
export const DEEP_RESEARCH_TOPIC_MIN = 8;
export const DEEP_RESEARCH_TOPIC_MAX = 500;
export const DEEP_RESEARCH_QUESTION_MIN = 3;
export const DEEP_RESEARCH_QUESTION_MAX = 300;
export const DEEP_RESEARCH_MAX_QUESTIONS = 20;
export const DEEP_RESEARCH_QUERIES_MIN = 5;
/** The code the server answers a start with when the job costs credit and the user has not agreed. */
export const DEEP_RESEARCH_CONSENT_CODE = 'DEEP_RESEARCH_CONSENT_REQUIRED';

// invariant(unit): how finely the budget slider moves (10 cents); the range and the default are admin settings, the server checks every amount.
export const DEEP_RESEARCH_BUDGET_STEP_MICRO_USD = 100_000;

/** The billing card hands its pick to the Deep research page in this query parameter. */
export const DEEP_RESEARCH_BUDGET_QUERY_KEY = 'budget';
export const DEEP_RESEARCH_REFUSAL_PREFIX = 'DEEP_RESEARCH_';
export const DEEP_RESEARCH_FREE_PLAN = 'free';
export const DEEP_RESEARCH_THREAD_TITLE_MAX = 80;

/** invariant(wire): the longest focus text the start route accepts; the server holds the same cap. */
export const DEEP_RESEARCH_FOCUS_MAX = 300;

/** research-service refused a job's words until the person decides about private details in them. */
export const DEEP_RESEARCH_PRIVACY_CODES: ReadonlySet<string> = new Set([
  'DEEP_DISCLOSURE_CONSENT_REQUIRED',
  'DEEP_DISCLOSURE_CREDENTIAL',
]);

/** Everything automatic. */
export const DEEP_RESEARCH_EMPTY_SCOPE: DeepResearchScopeDraft = {
  languageScope: DeepResearchLanguageScope.AUTOMATIC,
  researchLanguages: [],
  dateScope: DeepResearchDateScope.AUTO,
  dateFrom: '',
  dateTo: '',
};

export const DEEP_RESEARCH_EMPTY_FORM: DeepResearchFormDraft = {
  topic: '',
  focus: '',
  model: null,
  questions: '',
  maxQueries: '',
  ...DEEP_RESEARCH_EMPTY_SCOPE,
};

export const DEEP_RESEARCH_LANGUAGE_SCOPE_KEYS: ReadonlyArray<
  readonly [DeepResearchLanguageScope, string]
> = [
  [DeepResearchLanguageScope.AUTOMATIC, 'deepResearch.scope.languageAutomatic'],
  [DeepResearchLanguageScope.SINGLE, 'deepResearch.scope.languageSingle'],
  [DeepResearchLanguageScope.CHOSEN, 'deepResearch.scope.languageChosen'],
  [DeepResearchLanguageScope.ALL, 'deepResearch.scope.languageAll'],
];

export const DEEP_RESEARCH_DATE_SCOPE_KEYS: ReadonlyArray<
  readonly [DeepResearchDateScope, string]
> = [
  [DeepResearchDateScope.AUTO, 'deepResearch.scope.dateAuto'],
  [DeepResearchDateScope.DAY, 'deepResearch.scope.dateDay'],
  [DeepResearchDateScope.WEEK, 'deepResearch.scope.dateWeek'],
  [DeepResearchDateScope.MONTH, 'deepResearch.scope.dateMonth'],
  [DeepResearchDateScope.YEAR, 'deepResearch.scope.dateYear'],
  [DeepResearchDateScope.ALL_TIME, 'deepResearch.scope.dateAll'],
  [DeepResearchDateScope.CUSTOM, 'deepResearch.scope.dateCustom'],
];

export const DEEP_RESEARCH_ACTIVE_STATUSES: ReadonlySet<DeepResearchJobStatus> = new Set([
  DeepResearchJobStatus.QUEUED,
  DeepResearchJobStatus.RUNNING,
  DeepResearchJobStatus.WRITING,
  DeepResearchJobStatus.EXTENDING,
  DeepResearchJobStatus.PAUSED_BUDGET,
  DeepResearchJobStatus.PAUSED_OWNER,
  DeepResearchJobStatus.WAITING_REMOTE,
]);

/** A job in one of these is over: nothing about it changes any more. */
export const DEEP_RESEARCH_SETTLED_STATUSES: ReadonlySet<string> = new Set<string>([
  DeepResearchJobStatus.COMPLETED,
  DeepResearchJobStatus.COMPLETED_PARTIAL,
  DeepResearchJobStatus.CANCELLED,
  DeepResearchJobStatus.FAILED,
]);

/** A job in one of these is doing nothing until someone or something lets it go on. */
export const DEEP_RESEARCH_PAUSED_STATUSES: ReadonlySet<string> = new Set<string>([
  DeepResearchJobStatus.PAUSED_BUDGET,
  DeepResearchJobStatus.PAUSED_OWNER,
  DeepResearchJobStatus.WAITING_REMOTE,
]);

export const DEEP_RESEARCH_PAUSE_REASON_KEYS: Readonly<Record<DeepResearchPauseReason, string>> = {
  [DeepResearchPauseReason.BUDGET_REACHED]: 'deepResearchJobs.pause.budget',
  [DeepResearchPauseReason.OWNER]: 'deepResearchJobs.pause.owner',
  [DeepResearchPauseReason.CONSENT]: 'deepResearchJobs.pause.consent',
  [DeepResearchPauseReason.PROVIDER_OUTAGE]: 'deepResearchJobs.pause.outage',
  [DeepResearchPauseReason.BUSY]: 'deepResearchJobs.pause.busy',
};

export const DEEP_RESEARCH_STATUS_KEYS: Readonly<Record<DeepResearchJobStatus, string>> = {
  [DeepResearchJobStatus.QUEUED]: 'deepResearch.status.queued',
  [DeepResearchJobStatus.RUNNING]: 'deepResearch.status.running',
  [DeepResearchJobStatus.WRITING]: 'deepResearchJobs.status.writing',
  [DeepResearchJobStatus.EXTENDING]: 'deepResearchJobs.status.extending',
  [DeepResearchJobStatus.PAUSED_BUDGET]: 'deepResearchJobs.status.pausedBudget',
  [DeepResearchJobStatus.PAUSED_OWNER]: 'deepResearchJobs.status.pausedOwner',
  [DeepResearchJobStatus.WAITING_REMOTE]: 'deepResearchJobs.status.waitingRemote',
  [DeepResearchJobStatus.COMPLETED_PARTIAL]: 'deepResearchJobs.status.completedPartial',
  [DeepResearchJobStatus.COMPLETED]: 'deepResearch.status.completed',
  [DeepResearchJobStatus.CANCELLED]: 'deepResearch.status.cancelled',
  [DeepResearchJobStatus.FAILED]: 'deepResearch.status.failed',
};

export const DEEP_RESEARCH_REPORT_STATUS_KEYS: Readonly<
  Record<DeepResearchReportStatus.WRITING | DeepResearchReportStatus.UNAVAILABLE, string>
> = {
  [DeepResearchReportStatus.WRITING]: 'deepResearch.report.writing',
  [DeepResearchReportStatus.UNAVAILABLE]: 'deepResearch.report.unavailable',
};

export const DEEP_RESEARCH_STOP_KEYS: Readonly<Record<DeepResearchStopReason, string>> = {
  [DeepResearchStopReason.QUERY_CAP]: 'deepResearch.stop.queryCap',
  [DeepResearchStopReason.TIME_CAP]: 'deepResearch.stop.timeCap',
  [DeepResearchStopReason.COST_CAP]: 'deepResearch.stop.costCap',
  [DeepResearchStopReason.PAGE_CAP]: 'deepResearch.stop.pageCap',
  [DeepResearchStopReason.SATURATED]: 'deepResearch.stop.saturated',
  [DeepResearchStopReason.NO_NEW_QUERIES]: 'deepResearch.stop.noNewQueries',
  [DeepResearchStopReason.PROVIDERS_UNAVAILABLE]: 'deepResearch.stop.providersUnavailable',
  [DeepResearchStopReason.NO_SEARCH_PROVIDER]: 'deepResearch.stop.noSearchProvider',
  [DeepResearchStopReason.ALLOWANCE_USED]: 'deepResearch.stop.allowanceUsed',
  [DeepResearchStopReason.CANCELLED_BY_USER]: 'deepResearch.stop.cancelledByUser',
  [DeepResearchStopReason.FEATURE_SWITCHED_OFF]: 'deepResearch.stop.featureOff',
  [DeepResearchStopReason.PLAN_NO_LONGER_ALLOWS]: 'deepResearch.stop.planChanged',
  [DeepResearchStopReason.TOO_MANY_RESTARTS]: 'deepResearch.stop.tooManyRestarts',
  [DeepResearchStopReason.INTERNAL_ERROR]: 'deepResearch.stop.internalError',
  [DeepResearchStopReason.CONSENT_MISSING]: 'deepResearch.stop.consentMissing',
};

export const DEEP_RESEARCH_REFUSAL_KEYS: Readonly<Record<DeepResearchRefusal, string>> = {
  [DeepResearchRefusal.SWITCHED_OFF]: 'deepResearch.refusal.switchedOff',
  [DeepResearchRefusal.NOT_ON_PLAN]: 'deepResearch.refusal.notOnPlan',
  [DeepResearchRefusal.PLAN_UNREADABLE]: 'deepResearch.refusal.planUnreadable',
  [DeepResearchRefusal.ALREADY_RUNNING]: 'deepResearch.refusal.alreadyRunning',
  [DeepResearchRefusal.QUEUE_FULL]: 'deepResearch.refusal.queueFull',
  [DeepResearchRefusal.PLATFORM_DAILY_LIMIT]: 'deepResearch.refusal.dailyLimit',
  [DeepResearchRefusal.TOO_MANY_STARTS]: 'deepResearch.refusal.tooManyStarts',
  [DeepResearchRefusal.PLATFORM_BUDGET]: 'deepResearch.refusal.platformBudget',
  [DeepResearchRefusal.USER_BUDGET]: 'deepResearch.refusal.userBudget',
  [DeepResearchRefusal.NO_CREDIT_OR_LIMIT]: 'deepResearchJobs.refusal.noCreditOrLimit',
  [DeepResearchRefusal.EMAIL_NOT_VERIFIED]: 'deepResearchJobs.refusal.emailNotVerified',
  [DeepResearchRefusal.ACCOUNT_TOO_NEW]: 'deepResearchJobs.refusal.accountTooNew',
  [DeepResearchRefusal.BUDGET_OUT_OF_RANGE]: 'deepResearchJobs.refusal.budgetOutOfRange',
};

export const DEEP_RESEARCH_SETTING_LABEL_KEYS: Readonly<Record<DeepResearchSettingField, string>> =
  {
    [DeepResearchSettingField.MAX_CONCURRENT_JOBS]: 'deepResearch.admin.concurrent',
    [DeepResearchSettingField.MAX_QUEUED_JOBS]: 'deepResearch.admin.queued',
    [DeepResearchSettingField.MAX_ACTIVE_PER_USER]: 'deepResearch.admin.perUser',
    [DeepResearchSettingField.PLATFORM_JOBS_PER_DAY]: 'deepResearch.admin.daily',
    [DeepResearchSettingField.MAX_QUERIES_PER_JOB]: 'deepResearch.admin.maxQueries',
    [DeepResearchSettingField.MAX_PAGES_PER_JOB]: 'deepResearch.admin.maxPages',
    [DeepResearchSettingField.MAX_MINUTES_PER_JOB]: 'deepResearch.admin.maxMinutes',
    [DeepResearchSettingField.SEARCH_INTERVAL_MS]: 'deepResearch.admin.interval',
  };

export const DEEP_RESEARCH_PLAN_LABEL_KEYS: Readonly<Record<DeepResearchPlanField, string>> = {
  [DeepResearchPlanField.MAX_QUERIES]: 'deepResearch.admin.maxQueries',
  [DeepResearchPlanField.MAX_PAGES]: 'deepResearch.admin.maxPages',
  [DeepResearchPlanField.MAX_MINUTES]: 'deepResearch.admin.maxMinutes',
};

/** The three states of the main switch, in the order the admin reads them. */
export const DEEP_RESEARCH_AVAILABILITY_CHOICES: ReadonlyArray<{
  value: DeepResearchAvailability;
  labelKey: string;
  hintKey: string;
}> = [
  {
    value: DeepResearchAvailability.OFF,
    labelKey: 'deepResearchHub.availability.off',
    hintKey: 'deepResearchHub.availability.offHint',
  },
  {
    value: DeepResearchAvailability.ADMINS,
    labelKey: 'deepResearchHub.availability.admins',
    hintKey: 'deepResearchHub.availability.adminsHint',
  },
  {
    value: DeepResearchAvailability.EVERYONE,
    labelKey: 'deepResearchHub.availability.everyone',
    hintKey: 'deepResearchHub.availability.everyoneHint',
  },
];

export const DEEP_RESEARCH_DISCLOSURE_CATEGORY_KEYS: Readonly<
  Record<DeepResearchDisclosureCategory, string>
> = {
  [DeepResearchDisclosureCategory.CREDENTIAL]: 'deepResearch.disclosure.categoryCredential',
  [DeepResearchDisclosureCategory.PERSONAL]: 'deepResearch.disclosure.categoryPersonal',
  [DeepResearchDisclosureCategory.HEALTH_MONEY]: 'deepResearch.disclosure.categoryHealthMoney',
  [DeepResearchDisclosureCategory.CONFIDENTIAL]: 'deepResearch.disclosure.categoryConfidential',
};

// invariant(wire): mirrors the DEEP_JOB_* bounds in research-service (deep-research.constants.ts).
export const DEEP_RESEARCH_SETTING_BOUNDS: Record<
  DeepResearchSettingField,
  readonly [number, number]
> = {
  [DeepResearchSettingField.MAX_CONCURRENT_JOBS]: [1, 5],
  [DeepResearchSettingField.MAX_QUEUED_JOBS]: [1, 100],
  [DeepResearchSettingField.MAX_ACTIVE_PER_USER]: [1, 3],
  [DeepResearchSettingField.PLATFORM_JOBS_PER_DAY]: [0, 500],
  [DeepResearchSettingField.MAX_QUERIES_PER_JOB]: [5, 1000],
  [DeepResearchSettingField.MAX_PAGES_PER_JOB]: [1, 5000],
  [DeepResearchSettingField.MAX_MINUTES_PER_JOB]: [1, 180],
  [DeepResearchSettingField.SEARCH_INTERVAL_MS]: [500, 60_000],
};

// invariant(wire): the same ceilings for one plan's row.
export const DEEP_RESEARCH_PLAN_BOUNDS: Record<DeepResearchPlanField, readonly [number, number]> = {
  [DeepResearchPlanField.MAX_QUERIES]: [5, 1000],
  [DeepResearchPlanField.MAX_PAGES]: [1, 5000],
  [DeepResearchPlanField.MAX_MINUTES]: [1, 180],
};
