import type { DeepResearchReportWriteback } from '@claw/shared-types';

import type {
  DeepResearchClosingPart,
  DeepResearchLoopEnd,
} from '../enums/deep-research-writer-outcome.enum';
import type { DeepResearchWrittenPart, PackedPlan } from './deep-research.types';

/** `research.deep_job.sources_ready`, as chat reads it. Ids only; the topic and sources come from research-service. */
export type DeepResearchSourcesReady = {
  jobId: string;
  ownerId: string;
  threadId: string | null;
  assistantMessageId: string | null;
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

export type WriterNumbers = {
  reportWords: number;
  sectionOutputTokens: number;
  windowPercent: number;
  retries: number;
  lockTtlMs: number;
  doneTtlMs: number;
  timeoutMs: number;
  maxSourcesPerSection: number;
  excerptChars: number;
  assumedWindowTokens: number;
};

/** The closing parts that were written: a part that was not reached is absent or null. */
export type WriterExtras = ReadonlyMap<DeepResearchClosingPart, string | null>;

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
