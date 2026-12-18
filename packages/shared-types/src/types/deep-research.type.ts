import type {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchJobSize,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchReportOutcome,
  DeepResearchSettlement,
  DeepResearchSourceType,
} from '../enums/deep-research.enum';

/** Plan numbers for Deep research. `null` = no cap, `0` = the plan has none. */
export type DeepResearchPlanLimits = {
  /** Jobs per UTC calendar month included in the plan. */
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
};

/** What a user has left this month. `limit` and `remaining` are null when there is no cap. */
export type DeepResearchAllowanceSnapshot = {
  size: DeepResearchJobSize;
  limit: number | null;
  used: number;
  remaining: number | null;
  /** Price of one job above the monthly count, in micro-USD. */
  priceMicroUsd: number;
  creditAvailableMicroUsd: number;
  /** Administrators are never counted or charged. */
  exempt: boolean;
  /** Why a job could not start now, when it could not. */
  blockedBy: DeepResearchAdmissionReason | null;
};

/** research-service to auth-service. Idempotent on `(userId, requestId)`. */
export type DeepResearchAdmissionRequest = {
  userId: string;
  requestId: string;
  /** The user saw the price of this one job and agreed. */
  confirmedPaid: boolean;
};

export type DeepResearchAdmissionResult = {
  outcome: DeepResearchAdmissionOutcome;
  reason: DeepResearchAdmissionReason | null;
  size: DeepResearchJobSize;
  priceMicroUsd: number;
  limit: number | null;
  used: number;
  remaining: number | null;
  creditAvailableMicroUsd: number;
};

export type DeepResearchSettleRequest = {
  userId: string;
  requestId: string;
  settlement: DeepResearchSettlement;
};

/** The chat model that writes a job's report. */
export type DeepResearchReportModel = {
  provider: string;
  model: string;
};

/** One source as the report writer sees it. `note` and `excerpt` are untrusted web text. */
export type DeepResearchEvidenceSource = {
  /** The citation number; the only way a report may name a source. */
  index: number;
  url: string;
  host: string;
  title: string | null;
  note: string | null;
  excerpt: string | null;
  sourceType: DeepResearchSourceType;
  language: string | null;
  country: string | null;
  readRoute: DeepResearchReadRoute;
  ownershipLabel: DeepResearchOwnershipLabel;
  publishedAt: string | null;
};

/** What the owner is told about the job's own reading. */
export type DeepResearchCoverage = {
  searches: number;
  linksSeen: number;
  pagesRead: number;
  pagesNotOpened: number;
  languages: string[];
};

/** Everything chat-service needs to write one report. */
export type DeepResearchEvidence = {
  jobId: string;
  topic: string;
  focus: string | null;
  /** BCP 47 tag of the language the report is written in. */
  language: string;
  /** The plan's job size, which sets the report length (A8). Absent from an older research-service. */
  size?: DeepResearchJobSize;
  subQuestions: string[];
  sources: DeepResearchEvidenceSource[];
  coverage: DeepResearchCoverage;
  model: DeepResearchReportModel | null;
  threadId: string | null;
  assistantMessageId: string | null;
};

/** chat-service to research-service, once per job. */
export type DeepResearchReportWriteback = {
  userId: string;
  outcome: DeepResearchReportOutcome;
  markdown?: string;
  provider?: string;
  model?: string;
  wordCount?: number;
  /** The text ends early (a limit or a failed section) but is worth keeping. */
  partial?: boolean;
};
