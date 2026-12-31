import type {
  DeepResearchPriceLineKey,
  DeepResearchReportCallGrant,
  DeepResearchReportCallResult,
  DeepResearchReportModelRate,
} from '@claw/shared-types';

import type { PackedPlan } from './deep-research.types';

/**
 * One model call a Deep research job pays for, as the token chokepoint reads it. Only `issueJobFunding` makes one that
 * is accepted, and only once: an object of the same shape from anywhere else, a request body included, is refused.
 */
export type DeepResearchJobFunding = Readonly<{
  jobId: string;
  operationId: string;
  provider: string;
  model: string;
  maxOutputTokens: number;
  expiresAtMs: number;
}>;

/** The job that pays for a report, and whose it is. */
export type DeepResearchFundedJob = {
  jobId: string;
  userId: string;
  timeoutMs: number;
  /** How long an end that could not be booked is kept. */
  keepMs: number;
  /** Set for a call an option pays for, not the money kept for the report. */
  lineKey?: DeepResearchPriceLineKey.SECOND_REVIEW;
};

export type DeepResearchFundedCallInput = {
  provider: string;
  model: string;
  promptTokens: number;
  maxOutputTokens: number;
};

/** A granted call: what the chokepoint takes, and the id its end is told under. */
export type DeepResearchFundedCall = { funding: DeepResearchJobFunding; grantId: string };

export type DeepResearchCallEnd = Pick<DeepResearchReportCallResult, 'outcome' | 'usage'>;

/** An end research-service has not taken yet. `byOperation`: its id is the operation, for the grant never arrived. */
export type DeepResearchPendingEnd = DeepResearchCallEnd & { byOperation?: true };

/** Ends research-service has not taken yet, by grant or by operation. */
export type DeepResearchPendingBookings = Map<string, DeepResearchPendingEnd>;

export type DeepResearchGrantCheck = {
  grant: DeepResearchReportCallGrant;
  jobId: string;
  operationId: string;
  provider: string;
  model: string;
};

/** The money left for a report and one model's prices. */
export type ReportMoney = {
  /** Null: the job has no limit. */
  reserveMicroUsd: number | null;
  rate: Pick<DeepResearchReportModelRate, 'inputPerMillionMicroUsd' | 'outputPerMillionMicroUsd'>;
};

/** What a report could be written with. */
export type ReportBudgetInput = ReportMoney & {
  /** The sections still to write, every source in one of them, for a share of the room a section has for sources. */
  sectionsFor: (evidenceShare: number) => PackedPlan[];
  sectionPromptTokens: (plan: PackedPlan) => number;
  /** The prompt of one closing part before the new sections: its instructions and the sections already written. */
  closingPromptTokens: number;
  /** The most output one call may ask for. */
  maxOutputTokens: number;
  /** The output one section of this many needs to reach the words asked for. */
  neededOutputFor: (sections: number) => number;
};

export type ReportBudget = {
  plans: PackedPlan[];
  outputTokens: number;
  /** Sub-questions the money left no room for. */
  leftOut: number;
  /** Collected sources no section reads, for the same reason. */
  unreadSources: number;
  /** True when every section can have the length asked for. */
  full: boolean;
  /** How many sub-questions it answers, then how much text it can hold: to compare two plans. */
  questions: number;
  size: number;
};
