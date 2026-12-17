import type {
  DeepResearchEvidence,
  DeepResearchEvidenceSource,
  DeepResearchReportWriteback,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type {
  DeepResearchMessageState,
  DeepResearchModelWarning,
} from '../enums/deep-research-state.enum';
import type { DeepResearchStartKind } from '../enums/deep-research-start-kind.enum';
import type { DeepResearchSurfacePlan } from './deep-research-surface.types';

/** What chat asks research-service to start (CONTRACTS.md section 4, internal route). */
export type DeepResearchStartBody = {
  userId: string;
  threadId: string;
  userMessageId: string;
  assistantMessageId: string | null;
  topic: string;
  contextSummary?: string;
  language?: string;
  model: { provider: string; model: string };
  confirmedPaid: boolean;
  confirmedPriceMicroUsd?: number;
};

export type DeepResearchStartResult =
  | { kind: DeepResearchStartKind.STARTED; jobId: string }
  | { kind: DeepResearchStartKind.CONSENT; priceMicroUsd: number | null }
  | { kind: DeepResearchStartKind.REFUSED; code: string; status: number };

export type DeepResearchWriteResult = Pick<
  DeepResearchReportWriteback,
  'outcome' | 'markdown' | 'provider' | 'model' | 'wordCount' | 'partial'
>;

/** One planned section of the report; `indexes` are the evidence numbers it may cite. */
export type DeepResearchSectionPlan = {
  title: string;
  question: string;
  sources: DeepResearchEvidenceSource[];
};

/** The part of the model's window the report may use, in tokens. */
export type DeepResearchWindow = {
  contextTokens: number;
  outputTokens: number;
  evidenceBudgetTokens: number;
};

/** The model check shown before a job starts. */
export type DeepResearchPreflight = {
  provider: string;
  model: string;
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  warnings: DeepResearchModelWarning[];
  estimatedTokens: number;
  /** Null when the user's plan has no token limit. */
  remainingTokens: number | null;
  fits: boolean;
};

/** One written part of the report. */
export type DeepResearchWrittenPart = { title: string; markdown: string };

export type DeepResearchWriteOutcome = {
  parts: DeepResearchWrittenPart[];
  /** The text ended early: a limit, a stop or a failed section. */
  partial: boolean;
  /** Nothing usable was written. */
  empty: boolean;
  provider: string;
  model: string;
  usedFallback: boolean;
};

/** A model call for one prompt: the seam the writer is tested through. */
export type DeepResearchModelCall = (input: {
  provider: string;
  model: string;
  system: string;
  prompt: string;
  maxOutputTokens: number;
}) => Promise<{ content: string; provider: string; model: string }>;

export type { DeepResearchEvidence };

export type DeepResearchStartInput = {
  userId: string;
  threadId: string;
  topic: string;
  provider: string | undefined;
  model: string | undefined;
  confirmedPaid: boolean;
  /** A UUID from the page, once per send: the same one again returns the same job and messages. */
  clientRequestId?: string;
  /** The price the user agreed to; sent only together with confirmedPaid. */
  confirmedPriceMicroUsd?: number;
  /** The thread's recent turns before this one, for the planner's context summary. */
  recentTurns: ReadonlyArray<{ role: string; content: string }>;
  /** Set by a surface other than normal chat: what its run is made from once the sources are ready. */
  surface?: DeepResearchSurfacePlan;
  /** Stores the user's message under the id the job was keyed with. */
  storeUserMessage: (messageId: string) => Promise<ChatMessage>;
};

/** What `replayOf` needs of a start input. */
export type DeepResearchReplayInput = Pick<
  DeepResearchStartInput,
  'userId' | 'threadId' | 'clientRequestId'
>;

export type DeepResearchPreflightBody = { provider: string; model: string };

export type CitationCleanResult = { text: string; removed: number; cited: number[] };

export type PackedSection = {
  fenced: string;
  included: number[];
  /** Citation numbers that did not fit the window and were left out, never cut mid-source. */
  leftOut: number[];
};

export type PackedPlan = { title: string; question: string; packed: PackedSection };

export type PreflightFacts = {
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  remainingTokens: number | null;
};

export type PreflightNumbers = {
  reportWords: number;
  sectionOutputTokens: number;
  windowPercent: number;
  sections: number;
  evidenceTokensPerSection: number;
  warnSmallContextTokens: number;
  warnSmallOutputTokens: number;
};

export type ReportAssembly = {
  summary: string | null;
  sections: readonly DeepResearchWrittenPart[];
  disagreements: string | null;
  unverified: string | null;
  evidence: DeepResearchEvidence;
  partialNote: string | null;
};

export type DeepResearchMessageMeta = {
  jobId: string;
  state: DeepResearchMessageState;
  provider?: string;
  model?: string;
  usedFallback?: boolean;
  /** When a fallback model continued the report: the model that wrote the first sections (provider/model above is the one that finished it). */
  firstProvider?: string;
  firstModel?: string;
  sectionsDone?: number;
  sectionsTotal?: number;
  wordCount?: number;
  partialReason?: string;
  /** Only on the card of a surface other than normal chat (Compare, a lab): the plan of its run. */
  surface?: DeepResearchSurfacePlan;
};
