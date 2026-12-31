import type {
  DeepResearchDateScope,
  DeepResearchLanguageScope,
  DeepResearchMoneyView,
  DeepResearchQuote,
  DeepResearchQuoteLine,
} from '@claw/shared-types';
import type { UseQueryResult } from '@tanstack/react-query';

import type {
  DeepResearchAvailability,
  DeepResearchJobStatus,
  DeepResearchPlanField,
  DeepResearchRefusal,
  DeepResearchReportStatus,
  DeepResearchSettingField,
  DeepResearchStopReason,
} from '@/enums/deep-research.enum';
import type { ResearchEvidenceBundle } from '@/types';
import type { DeepResearchAllowance } from '@/types/deep-research-chat.types';
import type {
  DeepResearchDisclosureDecision,
  DeepResearchDisclosureText,
  UseDeepResearchDisclosureReturn,
} from '@/types/deep-research-disclosure.types';
import type {
  DeepResearchJobsAllowance,
  DeepResearchOptionsChoice,
  UseDeepResearchJobsListReturn,
  UseDeepResearchRowActionsReturn,
} from '@/types/deep-research-jobs.types';
import type { TranslateFunction } from '@/types/i18n.types';

/** The wire shapes of research-service `/research/deep` (ADR-253). */
export type DeepResearchCaps = {
  maxQueries: number;
  maxPages: number;
  maxMinutes: number;
};

/**
 * Why a job waits and until when. Every field is optional, so an older or a newer server still reads; the server
 * keeps sending the last `deadlineAt` after the job goes on, which keeps it polled.
 */
export type DeepResearchPause = {
  reason?: string | null;
  deadlineAt?: string | null;
  /** Which pause an answer belongs to. */
  pauseId?: string | null;
  revision?: number | null;
  /** How much can be added now. */
  topUp?: { minMicroUsd: number; maxMicroUsd: number } | null;
};

/** What deciding how often to ask about a job needs; the job page's, the list's and the card's shapes all fit. */
export type DeepResearchProgressState = {
  status: string;
  createdAt: string;
  finishedAt?: string | null;
  pause?: DeepResearchPause | null;
  expiresAt?: string;
};

/** What a paused job may still do inside its accepted limits; sent while its owner may give it a new focus. */
export type DeepResearchRemaining = { searches: number; pages: number; minutes: number };

export type DeepResearchJob = {
  id: string;
  status: DeepResearchJobStatus;
  /** Absent from a server that cannot pause. */
  pause?: DeepResearchPause | null;
  /** Absent from a server that does not price a job by its accepted limit. */
  money?: DeepResearchMoneyView | null;
  /** The owner pause, as the job's detail tells it; see `DeepResearchOwnerPauseJob`. */
  canPause?: boolean;
  pauseRequested?: boolean;
  redirect?: DeepResearchRemaining;
  /** When the job ends at the latest; sent only after a pause moved it. */
  expiresAt?: string;
  stopReason: DeepResearchStopReason | null;
  topic: string;
  questions: string[];
  /** When the report is deleted; absent while the job runs, without expiry, or from an older server. */
  reportExpiresAt?: string;
  reportNeverExpires?: boolean;
  threadId: string | null;
  runId: string;
  cancelRequested: boolean;
  caps: DeepResearchCaps;
  queriesUsed: number;
  pagesUsed: number;
  pagesRead: number;
  sourcesFound: number;
  failedQueries: number;
  activeSeconds: number;
  waitingUntil: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type DeepResearchReportSource = { index: number; title: string; url: string };

export type DeepResearchReportSection = {
  heading: string;
  /** `sources` are `index` values of the report's sources. */
  paragraphs: Array<{ text: string; sources: number[] }>;
};

export type DeepResearchReport =
  | { status: DeepResearchReportStatus.WRITING | DeepResearchReportStatus.UNAVAILABLE }
  | {
      status: DeepResearchReportStatus.READY;
      model: string;
      generatedAt: string;
      sections: DeepResearchReportSection[];
      sources: DeepResearchReportSource[];
    };

export type DeepResearchJobDetail = DeepResearchJob & {
  bundle: ResearchEvidenceBundle | null;
  /** Absent or null when no report was written (no model is set up for it). */
  report?: DeepResearchReport | null;
};

export type DeepResearchReportViewProps = {
  t: TranslateFunction;
  report: DeepResearchReport;
};

export type DeepResearchEligibility = {
  available: boolean;
  /** The person has a job to open, also when they may start no new one. Absent from an older server. */
  hasHistory?: boolean;
  reason: DeepResearchRefusal | null;
  caps: DeepResearchCaps | null;
  /** What a start with the form left as is runs under (the registry defaults); absent from an older server. */
  startCaps?: DeepResearchCaps | null;
  monthlyJobs: number | null;
  jobsUsedThisMonth: number;
  pricesSet: boolean;
  /** Added with Deep research in chat (ADR-307). Absent from an older server. */
  /** Null when auth-service could not be asked. */
  allowance?: DeepResearchAllowance | null;
  queueLength?: number;
  running?: number;
  /** The switch's state, sent to administrators only; null or absent for everyone else. */
  availability?: DeepResearchAvailability | null;
  /** True: a flagged question needs consent, and the form may offer a voice start. */
  disclosureCheck?: boolean;
};

export type StartDeepResearchRequest = {
  topic: string;
  /** The answer to the privacy warning, bound to the exact text. */
  disclosureConsent?: DeepResearchDisclosureDecision;
  /** The model that writes the report; absent means the user's default chat model. */
  model?: { provider: string; model: string };
  /** What to look at most closely. */
  focus?: string;
  /** The user agreed to pay for this job from their credit, this time. */
  confirmedPaid?: boolean;
  /** The price that was shown; the server believes `confirmedPaid` only for exactly this price. */
  confirmedPriceMicroUsd?: number;
  /** Buy this one job with a budget (micro-USD); the same number as the price agreed to. */
  budgetMicroUsd?: number;
  /** The extras chosen, exactly as quoted; paid inside the budget. */
  options?: DeepResearchQuoteLine[];
  questions?: string[];
  maxQueries?: number;
  maxPages?: number;
  maxMinutes?: number;
} & DeepResearchScopeWire;

/** The language and date part of a start or of a send; automatic sends nothing. */
export type DeepResearchScopeWire = {
  languageScope?: DeepResearchLanguageScope;
  researchLanguages?: string[];
  dateScope?: DeepResearchDateScope;
  dateFrom?: string;
  dateTo?: string;
};

export type DeepResearchSettings = {
  /** On for everyone: the old on/off flag, still sent and read. */
  enabled: boolean;
  /** The three-state switch; wins over `enabled` when sent. */
  availability?: DeepResearchAvailability;
  maxConcurrentJobs: number;
  maxQueuedJobs: number;
  maxActiveJobsPerUser: number;
  platformJobsPerDay: number;
  platformMonthlyBudgetMicroUsd: number | null;
  maxQueriesPerJob: number;
  maxPagesPerJob: number;
  maxMinutesPerJob: number;
  searchIntervalMs: number;
};

/** The retired monthly count is no longer shown or sent; the server keeps what it stored. */
export type DeepResearchPlanLimit = DeepResearchCaps & {
  /** The administrator's own view always carries the cap, `null` when none is set. */
  maxCostMicroUsd: number | null;
  monthlyJobs?: number;
};

export type DeepResearchPlan = DeepResearchPlanLimit & { planSlug: string };

export type DeepResearchWorkerState = { seenAt: string | null; alive: boolean };

export type DeepResearchAdminView = {
  settings: DeepResearchSettings;
  availability: DeepResearchAvailability;
  worker: DeepResearchWorkerState;
  plans: DeepResearchPlan[];
  usage: {
    activeJobs: number;
    queuedJobs: number;
    jobsToday: number;
    monthCostMicroUsd: number;
  };
  planDefaults: DeepResearchPlanLimit;
};

/** The start form as typed. */
export type DeepResearchFormDraft = {
  topic: string;
  focus: string;
  /** Null: the user's default chat model. */
  model: { provider: string; model: string } | null;
  questions: string;
  maxQueries: string;
} & DeepResearchScopeDraft;

/** The language and date choices as picked, on the start card and on a chat send. */
export type DeepResearchScopeDraft = {
  /** Which languages are searched; not the interface language and not the report language. */
  languageScope: DeepResearchLanguageScope;
  researchLanguages: string[];
  dateScope: DeepResearchDateScope;
  dateFrom: string;
  dateTo: string;
};

export type DeepResearchScopeFieldsProps = {
  t: TranslateFunction;
  locale: string;
  draft: DeepResearchScopeDraft;
  onChange: (patch: Partial<DeepResearchScopeDraft>) => void;
  /** The most searches this start makes, where the screen knows it: too few for the languages is told before it. */
  searches?: number;
};

export type DeepResearchSettingsDraft = Record<DeepResearchSettingField, string> & {
  availability: DeepResearchAvailability;
  budgetUsd: string;
};

export type DeepResearchPlanDraft = Record<DeepResearchPlanField, string> & {
  maxCostUsd: string;
};

export type UseDeepResearchFormReturn = {
  draft: DeepResearchFormDraft;
  canSubmit: boolean;
  isStarting: boolean;
  errorKey: string | null;
  /** The paid-job box is open: the monthly count is used and the job costs credit. */
  consentOpen: boolean;
  /** The user agreed to pay, this time. */
  /** The server's quote; null when this person does not pay under one. */
  quote: DeepResearchQuote | null;
  confirmPaid: (budgetMicroUsd?: number) => void;
  /** Null when the server offers no extras: nothing extra is shown or sent. */
  options: DeepResearchOptionsChoice | null;
  /** The privacy step for a flagged question. */
  disclosure: UseDeepResearchDisclosureReturn;
  dismissConsent: () => void;
  change: (patch: Partial<DeepResearchFormDraft>) => void;
  submit: () => void;
};

export type UseDeepResearchActionsReturn = {
  errorKey: string | null;
  isAttaching: boolean;
  useInChat: (job: DeepResearchJob) => void;
};

export type UseDeepResearchPageReturn = {
  t: TranslateFunction;
  locale: string;
  eligibility: DeepResearchEligibility | null;
  allowance: DeepResearchJobsAllowance | null;
  isLoading: boolean;
  isError: boolean;
  form: UseDeepResearchFormReturn;
  /** A job of theirs still going, to open from the "already running" notice. */
  runningJobId: string | null;
  list: UseDeepResearchJobsListReturn;
  rowActions: UseDeepResearchRowActionsReturn;
};

export type DeepResearchStartCardProps = {
  t: TranslateFunction;
  locale: string;
  eligibility: DeepResearchEligibility;
  allowance: DeepResearchJobsAllowance | null;
  form: UseDeepResearchFormReturn;
};

export type DeepResearchResultCardProps = {
  t: TranslateFunction;
  locale: string;
  job: DeepResearchJobDetail;
  isAttaching: boolean;
  onUseInChat: (job: DeepResearchJob) => void;
};

export type DeepResearchPlanRow = {
  planSlug: string;
  planName: string;
  draft: DeepResearchPlanDraft;
  isDirty: boolean;
};

export type NamedBillingPlan = { slug: string; name: string };

/** One admin write and what to reset when it succeeded. */
export type DeepResearchWrite = {
  run: () => Promise<unknown>;
  done: () => void;
};

export type UseDeepResearchAdminDataReturn = {
  view: DeepResearchAdminView | null;
  isError: boolean;
  isSaving: boolean;
  errorKey: string | null;
  save: (body: DeepResearchSettings | null, done: () => void) => void;
  savePlan: (planSlug: string, body: DeepResearchPlanLimit | null, done: () => void) => void;
  removePlan: (planSlug: string) => void;
};

export type UseDeepResearchSettingsDraftReturn = {
  draft: DeepResearchSettingsDraft | null;
  changeSettings: (patch: Partial<DeepResearchSettingsDraft>) => void;
  saveSettings: () => void;
};

export type UseDeepResearchPlanRowsReturn = {
  rows: DeepResearchPlanRow[];
  addable: NamedBillingPlan[];
  changePlan: (planSlug: string, patch: Partial<DeepResearchPlanDraft>) => void;
  savePlan: (planSlug: string) => void;
  addPlan: (planSlug: string) => void;
};

export type UseDeepResearchAdminReturn = {
  t: TranslateFunction;
  locale: string;
  view: DeepResearchAdminView | null;
  isError: boolean;
  draft: DeepResearchSettingsDraft | null;
  changeSettings: (patch: Partial<DeepResearchSettingsDraft>) => void;
  saveSettings: () => void;
  isSaving: boolean;
  rows: DeepResearchPlanRow[];
  addable: NamedBillingPlan[];
  changePlan: (planSlug: string, patch: Partial<DeepResearchPlanDraft>) => void;
  savePlan: (planSlug: string) => void;
  removePlan: (planSlug: string) => void;
  addPlan: (planSlug: string) => void;
  errorKey: string | null;
};

export type DeepResearchAdminSettingsProps = {
  controller: UseDeepResearchAdminReturn;
  draft: DeepResearchSettingsDraft;
};

export type DeepResearchAdminPlanRowProps = {
  controller: UseDeepResearchAdminReturn;
  row: DeepResearchPlanRow;
};

export type DeepResearchQueriesReturn = {
  eligibility: UseQueryResult<DeepResearchEligibility>;
};

export type UseDeepResearchComposerLinkReturn = {
  visible: boolean;
  label: string;
};

export type UseDeepResearchDisclosureParams = {
  /** Off: a start goes straight on. The server enforces the rule whatever the browser does. */
  enabled: boolean;
  onCleared: (request: StartDeepResearchRequest) => void;
  onRedacted: (text: DeepResearchDisclosureText) => void;
  onFailed: (error: unknown) => void;
};
