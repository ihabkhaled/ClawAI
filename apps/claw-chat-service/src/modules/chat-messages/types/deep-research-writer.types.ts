import type { DeepResearchReportWriteback } from '@claw/shared-types';

import type {
  DeepResearchClosingPart,
  DeepResearchLoopEnd,
} from '../enums/deep-research-writer-outcome.enum';
import type { DeepResearchFundedJob, ReportBudget } from './deep-research-report-funding.types';
import type {
  DeepResearchMessageMeta,
  DeepResearchWrittenPart,
  PackedPlan,
} from './deep-research.types';

/** `research.deep_job.sources_ready`, as chat reads it. Ids only; the topic and sources come from research-service. */
export type DeepResearchSourcesReady = {
  jobId: string;
  ownerId: string;
  threadId: string | null;
  assistantMessageId: string | null;
  /** True when the job pays for its own report (a newer price rule): every call then needs its grant. */
  priced?: boolean;
  /** True for a regenerate of a finished report: same job, no write-back. */
  rewrite?: boolean;
};

/** What one writer run knows about the model it is using. */
export type WriterModel = {
  provider: string;
  model: string;
  usedFallback: boolean;
  /** The model that wrote the first sections, when a fallback continued the report. */
  first?: { provider: string; model: string };
};

/** The finished sections of a job's report, kept until it is written back, so a restarted writer goes on from them. */
export type WriterCheckpoint = {
  parts: DeepResearchWrittenPart[];
  plans: PackedPlan[];
};

export type WriterNumbers = {
  /** The words this report targets: the plan size's setting, or the smaller report the user chose. */
  reportWords: number;
  /** The plan size's full length, to tell a smaller report from a full one. */
  fullWords: number;
  /** Sections a full report is estimated to have; a smaller one keeps the same share of them. */
  estimatedSections: number;
  sectionOutputTokens: number;
  windowPercent: number;
  retries: number;
  retryDelayMs: number;
  lockTtlMs: number;
  doneTtlMs: number;
  timeoutMs: number;
  maxSourcesPerSection: number;
  excerptChars: number;
  assumedWindowTokens: number;
};

/** What the start stored on the message that the writer must keep: the language and a chosen smaller length. */
export type WriterKept = { language?: string; reportWords?: number };

/** The message a job writes into, as the writer reads it. */
export type DeepResearchMessageTarget = { content: string; meta: DeepResearchMessageMeta };

/** The closing parts that were written: a part that was not reached is absent or null. */
export type WriterExtras = ReadonlyMap<DeepResearchClosingPart, string | null>;

/** What a job that pays for its report can have written: the job, and the plan its money covers. */
export type WriterFunding = {
  job: DeepResearchFundedJob;
  budget: ReportBudget;
  /** Sections left out by the reader's own choice of a smaller report. */
  leftOutByChoice: number;
};

/** The model a paid report is written with, and its plan. */
export type WriterFundedPick = {
  model: { provider: string; model: string };
  funded: WriterFunding;
};

/** The model that goes on after one failed; with its plan when the job pays. */
export type WriterNextModel = Pick<WriterFundedPick, 'model'> & Partial<WriterFundedPick>;

export type WriterLoop = {
  parts: DeepResearchWrittenPart[];
  end: DeepResearchLoopEnd;
  /** The sections this run planned, in order; the finished ones are the first `parts.length`. */
  plans: PackedPlan[];
  extras?: WriterExtras;
};

/** What the writer sends to research-service: the outcome, and the report when there is one. */
export type DeepResearchReportResult = Pick<DeepResearchReportWriteback, 'outcome'> &
  Partial<Omit<DeepResearchReportWriteback, 'userId' | 'outcome'>>;

/** The message a rewrite starts from, kept so the old report can come back. */
export type DeepResearchRewriteTarget = {
  id: string;
  threadId: string;
  content: string;
  metadata: unknown;
};
