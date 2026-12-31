import type {
  DeepResearchBudgetTerms,
  DeepResearchDateScope,
  DeepResearchEvidence,
  DeepResearchEvidenceSource,
  DeepResearchJobSize,
  DeepResearchLanguageScope,
  DeepResearchQuoteLine,
  DeepResearchReportWriteback,
  PaygFreeAllowanceView,
  PaygWalletSnapshot,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type {
  DeepResearchMessageState,
  DeepResearchModelWarning,
} from '../enums/deep-research-state.enum';
import type { DeepResearchStartKind } from '../enums/deep-research-start-kind.enum';
import type { DeepResearchReportLength } from '../enums/deep-research-report-length.enum';
import type { DeepResearchSurfacePlan } from './deep-research-surface.types';

/** What chat asks research-service to start (CONTRACTS.md section 4, internal route). */ import type { DeepResearchSecondReview } from './deep-research-review.types';

export type DeepResearchStartBody = {
  userId: string;
  threadId: string;
  userMessageId: string;
  assistantMessageId: string | null;
  topic: string;
  contextSummary?: string;
  language?: string;
  /** The optional "focus" the user typed; research-service steers the plan with it. */
  focus?: string;
  model: { provider: string; model: string };
  confirmedPaid: boolean;
  confirmedPriceMicroUsd?: number;
  /** Buy this job with a budget, micro-USD (ADR-311). */
  budgetMicroUsd?: number;
  /** The options added to that budget, as quoted. */
  options?: DeepResearchQuoteLine[];
  /** The person's answer to the privacy warning (ADR-352). */
  disclosureConsent?: DeepResearchDisclosureConsent;
} & DeepResearchScopeChoice;

/** The languages to search and the publication dates, as the send carried them; absent = automatic. */
export type DeepResearchScopeChoice = {
  languageScope?: DeepResearchLanguageScope;
  researchLanguages?: string[];
  dateScope?: DeepResearchDateScope;
  dateFrom?: string;
  dateTo?: string;
};

export type DeepResearchDisclosureConsent = { revision: string; locale: string };

export type DeepResearchStartResult =
  | { kind: DeepResearchStartKind.STARTED; jobId: string }
  | {
      kind: DeepResearchStartKind.CONSENT;
      priceMicroUsd: number | null;
      /** The range a buyer may pick from, as research-service passed it (ADR-311). */
      budget?: DeepResearchBudgetTerms;
    }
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

/** What the interface may offer instead when the full report does not fit the user's remaining allowance (N1). */
export type DeepResearchPreflightOptions = {
  /** Other models that can write the full report within the allowance, best first. Empty when none can. */
  otherModels: Array<{ provider: string; model: string; estimatedTokens: number }>;
};

/** The model check shown before a job starts (the same shape for a picked model and for the AUTO suggestion). */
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
  /** The plan's job size, which sets the length of the full report. */
  size: DeepResearchJobSize;
  /** The words of the report this check priced: the full length, or the smaller one when `reportLength` is SMALL. */
  reportWords: number;
  reportLength: DeepResearchReportLength;
  /**
   * The smaller report priced for this model (chosen by the user with `smallerReport: true` on the send). The screen
   * offers it only when `fits` is true. Null when this check already priced the smaller report.
   */
  smallerReport: { reportWords: number; estimatedTokens: number; fits: boolean } | null;
  /** Null when the report fits; otherwise the other writer models whose full report would. */
  options: DeepResearchPreflightOptions | null;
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
export type DeepResearchModelCallInput = {
  provider: string;
  model: string;
  system: string;
  prompt: string;
  maxOutputTokens: number;
};
export type DeepResearchModelCall = (
  input: DeepResearchModelCallInput,
) => Promise<{ content: string; provider: string; model: string }>;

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
  /** Buy this job with a budget, micro-USD; sent with confirmedPaid and the same amount as the price (ADR-311). */
  budgetMicroUsd?: number;
  /** The options added to that budget, as quoted. */
  options?: DeepResearchQuoteLine[];
  /** The thread's recent turns before this one, for the planner's context summary and the report's language. */
  recentTurns: ReadonlyArray<{ role: string; content: string }>;
  /** The user's smaller-report choice (N1). Absent = the full report of the plan's size. */
  reportLength?: DeepResearchReportLength;
  /** The optional focus box of the send, at most 300 characters. */
  focus?: string;
  /** The person's answer to the privacy warning; research-service checks it against the text. */
  disclosureConsent?: DeepResearchDisclosureConsent;
  /** The language and date choice of the send. */
  scope?: DeepResearchScopeChoice;
  /** The model the user usually writes with in this chat; used when none was picked, before the admin's writer list. */
  defaultModel?: { provider: string; model: string };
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

export type DeepResearchPreflightBody = {
  provider: string;
  model: string;
  smallerReport?: boolean;
};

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
  /** The model's measured streaming speed, or null when it cannot be known (too few long answers). */
  tokensPerSecond?: number | null;
};

export type PreflightNumbers = {
  reportWords: number;
  sectionOutputTokens: number;
  windowPercent: number;
  sections: number;
  evidenceTokensPerSection: number;
  warnSmallContextTokens: number;
  warnSmallOutputTokens: number;
  warnSlowTokensPerSecond: number;
};

export type ReportAssembly = {
  summary: string | null;
  sections: readonly DeepResearchWrittenPart[];
  disagreements: string | null;
  unverified: string | null;
  evidence: DeepResearchEvidence;
  partialNote: string | null;
  /** Another model's check of the sections, when the job bought one. */
  review?: DeepResearchSecondReview;
};

/** One line of the card's progress, in words the interface translates: `key` is a message key, `params` are numbers. */
export type DeepResearchNarration = { key: string; params?: { done: number; total: number } };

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
  /** BCP 47 tag the report is written in: chosen from the user's message at the start; wins over the planner's. */
  language?: string;
  /** The words this report targets, when the user chose the smaller one (N1). Absent = the plan size's setting. */
  reportWords?: number;
  /** What the job is doing now, as an interface message key (never model text), with its counters. */
  narration?: DeepResearchNarration;
  wordCount?: number;
  partialReason?: string;
  /** Only on the card of a surface other than normal chat (Compare, a lab): the plan of its run. */
  surface?: DeepResearchSurfacePlan;
};

/** What the start stores on the placeholder message once research-service admitted the job. */
export type DeepResearchStoredIds = {
  userMessageId: string;
  assistantMessageId: string;
  provider: string;
  model: string;
  jobId: string;
  language: string | undefined;
  reportWords: number | undefined;
};

/** The figures of the user's credit wallet the writer check reads (the rest of auth's snapshot is left out). */
export type DeepResearchWalletFacts = Pick<
  PaygWalletSnapshot,
  'availableMicroUsd' | 'purchasedMicroUsd' | 'adminBypass' | 'meteringEnabled'
> & {
  freeAllowance?: Pick<
    PaygFreeAllowanceView,
    'limit' | 'used' | 'remaining' | 'meterUsedPercent'
  > | null;
};
