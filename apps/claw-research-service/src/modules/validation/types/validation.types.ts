import type { CitationCheckStatus } from '../enums/citation-check-status.enum';
import type { ClaimAssessor } from '../enums/claim-assessor.enum';
import type { CredibilityLevel } from '../enums/credibility-level.enum';
import type { CredibilityReason } from '../enums/credibility-reason.enum';
import type { EvidenceRelation } from '../enums/evidence-relation.enum';
import type { EvidenceStatus } from '../enums/evidence-status.enum';
import type { NumberKind } from '../enums/number-kind.enum';
import type { SourceClass } from '../enums/source-class.enum';
import type { TimelineEventKind } from '../enums/timeline-event-kind.enum';

export type SourceCredibility = {
  sourceClass: SourceClass;
  level: CredibilityLevel;
  /** 0..1, never shown without `reasons`. */
  score: number;
  reasons: CredibilityReason[];
};

export type SourceAssessment = SourceCredibility & {
  itemId: string;
  /** Lower-case host without `www.`. */
  host: string;
  /** Sources that carry the same text share one cluster id; it counts once. */
  clusterId: string;
  /** The cluster's representative, when this source is a copy of it. */
  copyOf: string | null;
};

export type SyndicationCluster = {
  id: string;
  representativeItemId: string;
  itemIds: string[];
};

/** A number read from a sentence, in one canonical form. */
export type ClaimNumber = {
  value: number;
  /** Canonical unit (`%`, `usd`, `m`, `km`, …); null for a year. */
  unit: string | null;
  kind: NumberKind;
};

/** One checkable sentence of one source. */
export type ClaimSentence = {
  itemId: string;
  clusterId: string;
  text: string;
  /** Topic words only: numbers and filler left out. */
  tokens: ReadonlySet<string>;
  numbers: ClaimNumber[];
  /** Seconds into the page's media, for a sentence of its timed transcript. */
  timestampSec?: number;
};

export type ClaimEvidenceEdge = {
  itemId: string;
  relation: EvidenceRelation;
  /** Verbatim sentence of that source's delivered text. */
  quote: string;
  /** The quote was found in the source text the run delivered. */
  quoteVerified: boolean;
  /** Where in the media the quote is said, for a timed transcript. */
  timestampSec?: number;
  /** MODEL when a model, not code, matched this sentence to the claim (ADR-252). */
  matchedBy: ClaimAssessor;
};

export type ClaimExplanationParams = {
  /** Some of the claim's sentences deny it or call it a myth: the figure verifies nothing. */
  refutationWording: boolean;
  independentSupport: number;
  independentContradict: number;
  copiesNotCounted: number;
  hasHighCredibility: boolean;
  /** How many of the counted sources only a model matched (ADR-252). */
  modelMatches: number;
};

export type AssessedClaim = {
  id: string;
  text: string;
  status: EvidenceStatus;
  /** MODEL when any counted source was matched by a model: such a claim is never VERIFIED. */
  assessedBy: ClaimAssessor;
  /** One plain sentence saying why; `params` carries the same facts for a UI. */
  explanation: string;
  params: ClaimExplanationParams;
  evidence: ClaimEvidenceEdge[];
};

export type ClaimDisagreement = {
  claimId: string;
  /** One side per host: what each reports, numbers only. */
  sides: Array<{ itemId: string; host: string; figures: string[] }>;
};

export type TimelineEvent = {
  /** `yyyy-mm-dd` for a publish date, `yyyy` for a year named in a claim. */
  date: string;
  kind: TimelineEventKind;
  itemId: string;
  claimId?: string;
};

/** `bundle.validation` (B5, additive). Absent when there was nothing to assess. */
export type EvidenceValidation = {
  version: 1;
  sources: SourceAssessment[];
  clusters: SyndicationCluster[];
  independentSources: number;
  syndicatedCopies: number;
  claims: AssessedClaim[];
  disagreements: ClaimDisagreement[];
  timeline: TimelineEvent[];
};

/** One source as the validator reads it. */
export type ValidationItem = {
  id: string;
  url: string;
  snippet: string;
  source: string;
  publishedAt: string | null;
  contentHash?: string;
  platformCategory?: string;
  thin?: boolean;
  /** The evidence bundle withheld the text because it instructs a model. */
  instructionsWithheld?: true;
  /** Timed transcript lines of the page's video (B6): a claim quoted from one gets its time. */
  segments?: ReadonlyArray<{ startSec: number; text: string }>;
};

export type ValidationInput = {
  items: readonly ValidationItem[];
  /** The question and the queries: a claim must be about them. */
  topic: string;
  /** Sentence pairs a model matched and code accepted (ADR-252). Absent: code only. */
  modelPairs?: readonly ModelClaimPair[];
};

/** One sentence of one source, as a pair names it. */
export type ClaimSentenceRef = {
  itemId: string;
  text: string;
};

/** Two sentences of two independent sources that state the same or the opposite point. */
export type ModelClaimPair = {
  left: ClaimSentenceRef;
  right: ClaimSentenceRef;
  relation: EvidenceRelation;
};

/** A claim with the sentence it starts from and the sentences matched to it. */
export type ClaimEntry = {
  claim: AssessedClaim;
  origin: ClaimSentence;
  matches: ClaimMatch[];
};

export type ShingledItem = {
  item: ValidationItem;
  shingles: ReadonlySet<number>;
};

export type CitationToCheck = {
  url: string;
  quote?: string;
};

export type CitationSourceText = {
  url: string;
  text: string;
};

export type CitationCheckResult = {
  url: string;
  status: CitationCheckStatus;
};

/** What the claim assessment reads besides the claim itself. */
export type ClaimContext = {
  /** Every figure-bearing sentence of every source. */
  sentences: readonly ClaimSentence[];
  assessments: ReadonlyMap<string, SourceAssessment>;
  clusterSizes: ReadonlyMap<string, number>;
  /** Sources that are only a search snippet: the page was not read. */
  snippetOnly: ReadonlySet<string>;
  /** On-topic sentences that deny something or call it a myth. */
  refutations: readonly ClaimSentence[];
  /** The delivered text of each source: every quote is checked against it. */
  textByItem: ReadonlyMap<string, string>;
};

export type ClaimMatch = {
  sentence: ClaimSentence;
  relation: EvidenceRelation;
  /** A model made this match; absent: code did. */
  byModel?: boolean;
};

/** The independent counts a status is decided from. */
export type ClaimStanding = {
  support: number;
  contradict: number;
  supportHasHigh: boolean;
  strongestSupport: number;
  strongestContradict: number;
  originWeak: boolean;
};
