import type {
  HighlightAgreement,
  HighlightBoundaryQuality,
  HighlightCategory,
  HighlightClipExplanation,
  HighlightModerationFlag,
  HighlightVerificationStatus,
  Locale,
} from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightObservationEvent } from '../../contracts/schemas/highlight-observation-event.schema';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import type {
  HighlightCandidateDetails,
  HighlightCandidateEvidence,
} from '../../contracts/schemas/highlight-candidate.schema';
import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import type { HighlightSpeechSegment } from '../../contracts/types/highlight-speech.types';
import type { HighlightDropReason } from '../enums/highlight-drop-reason.enum';
import type {
  highlightJudgeEnvelopeSchema,
  highlightJudgeItemSchema,
} from '../schemas/highlight-judge-reply.schema';

export type HighlightJudgeEnvelope = z.infer<typeof highlightJudgeEnvelopeSchema>;
export type HighlightJudgeItem = z.infer<typeof highlightJudgeItemSchema>;

/** What a judge was asked about, so its reply can be checked against it. */
export type HighlightJudgeReplyContext = {
  /** The candidates of this batch by key. */
  batch: ReadonlyMap<string, HighlightStoredCandidate>;
  allowed: readonly HighlightCategory[];
  language: Locale;
  /** The candidates an image was sent for. */
  imaged: ReadonlySet<string>;
};

export type HighlightSpan = {
  startMs: number;
  endMs: number;
};

export type HighlightSpeechLine = HighlightSpan & {
  text: string;
};

/** The events of one `highlight_observations` row, read back. */
export type HighlightObservedRow = {
  modelKey: string;
  events: unknown;
};

/** One observed event a candidate may grow from. */
export type HighlightSeed = {
  event: HighlightObservationEvent;
  /** True for a local loudness, motion or cut detector. */
  isSignal: boolean;
  peakMs: number;
  strength: number;
};

export type HighlightSeedCluster = {
  anchor: HighlightSeed;
  members: HighlightSeed[];
};

/** What the cut rules read: where somebody speaks, the outro and the measured signals. */
export type HighlightTimeline = {
  durationMs: number;
  silentSeconds: ReadonlySet<number>;
  cutSeconds: ReadonlySet<number>;
  /** Stretches of speech with no clean place inside, in time order. */
  speech: readonly HighlightSpan[];
  /** Outro, sponsor and call-to-action parts no clip may touch. */
  promos: readonly HighlightSpan[];
  /** Measured silences, sentence end or not: where a cut in speech chops no word. */
  pauses: readonly HighlightSpan[];
};

export type HighlightTimelineSources = {
  durationMs: number;
  signals: readonly HighlightSignalSecond[];
  speech: readonly HighlightSpeechSegment[];
};

/** A place a clip may be cut, and what choosing it costs. `clean` means measured. */
export type HighlightEdgePoint = {
  ms: number;
  penaltyMs: number;
  clean: boolean;
};

export type HighlightPair = {
  start: HighlightEdgePoint;
  end: HighlightEdgePoint;
};

export type HighlightPairSearch = {
  starts: readonly HighlightEdgePoint[];
  ends: readonly HighlightEdgePoint[];
  /** Where the clip would be cut with no places to choose from. */
  aim: HighlightSpan;
  request: HighlightCutRequest;
  allowed: (span: HighlightSpan) => boolean;
};

export type HighlightCutRequest = {
  coreStartMs: number;
  coreEndMs: number;
  payoffMs: number;
  minMs: number;
  maxMs: number;
};

export type HighlightCut = HighlightSpan & {
  boundary: HighlightBoundaryQuality;
  /** An edge falls inside speech: no clean pair fitted. Such a cut gives way to any clean one. */
  midSpeech: boolean;
};

/** A moment one window proposes, already cut to the user's clip length. */
export type HighlightProposal = HighlightCut & {
  payoffMs: number;
  score: number;
  category: HighlightCategory;
  reason: string;
  evidence: HighlightCandidateEvidence;
};

export type HighlightWindow = {
  index: number;
  /** The moments that peak in `[ownFromMs, ownToMs)` belong to this window. */
  ownFromMs: number;
  ownToMs: number;
  /** What is read for them. */
  readFromMs: number;
  readToMs: number;
};

export type HighlightWindowMaterial = {
  window: HighlightWindow;
  rows: readonly HighlightObservedRow[];
  timeline: HighlightTimeline;
  minMs: number;
  maxMs: number;
  categories: readonly HighlightCategory[];
};

/** A stored candidate as JUDGE reads it. */
export type HighlightStoredCandidate = HighlightSpan & {
  id: string;
  candidateKey: string;
  category: HighlightCategory;
  reason: string;
  localScore: number;
  payoffMs: number;
  evidence: HighlightCandidateEvidence;
  boundary: HighlightBoundaryQuality;
};

export type HighlightCandidateRow = {
  id: string;
  candidateKey: string;
  startMs: number;
  endMs: number;
  category: string;
  reason: string;
  evidence: unknown;
  localScore: number;
  details: unknown;
};

export type HighlightStageUnitRow = {
  unitKey: string;
  phase: number;
  status: string;
  result: unknown;
};

export type HighlightQuorum = {
  /** Picks that finished enough of their own batches. */
  qualified: number[];
  /** Picks that still can. */
  viable: number[];
};

/** One judge's checked opinion of one candidate. */
export type HighlightJudgeVote = {
  candidateKey: string;
  candidateId: string;
  hook: number;
  payoff: number;
  standalone: number;
  categoryFit: number;
  category: HighlightCategory | null;
  keep: boolean;
  why: string;
  flags: HighlightModerationFlag[];
  betterStartMs: number | null;
  betterEndMs: number | null;
  /** Null unless this judge was sent an image of the candidate. */
  framesSupport: boolean | null;
  duplicateOfKey: string | null;
  evidenceMs: number[];
};

export type HighlightJurorVote = HighlightJudgeVote & {
  position: number;
};

export type HighlightJudgeImage = {
  candidateKey: string;
  base64: string;
  startMs: number;
  endMs: number;
  /** A sweep sheet (the payoff's, 1 frame every half second) or the candidate's own close look. */
  kind: HighlightJudgeImageKind;
  /** Frames the sheet holds. */
  frames: number;
};

export type HighlightJudgeImageKind = 'sweep' | 'look';

/** Where a candidate's close-look sheet is stored, read from the CANDIDATES unit that cut it. */
export type HighlightStoredLook = HighlightSpan & {
  candidateKey: string;
  frames: number;
  relativePath: string;
};

/** A close-look sheet as one CANDIDATES look unit stores it: the stored look plus its file size (a decimal string) and hash. */
export type HighlightCutLook = HighlightStoredLook & { bytes: string; sha256: string };

export type HighlightStoredSweepSheet = HighlightSpan & {
  relativePath: string;
};

export type HighlightJudgeMaterial = {
  speech: readonly HighlightSpeechLine[];
  rows: readonly HighlightObservedRow[];
};

/** A candidate with what the panel's scores add up to. */
export type HighlightScoredCandidate = {
  candidate: HighlightStoredCandidate;
  votes: HighlightJurorVote[];
  cut: HighlightCut;
  category: HighlightCategory;
  finalScore: number;
  leadQuality: number;
  support: number;
  keeps: number;
  agreementScore: number;
  agreement: HighlightAgreement;
  verification: HighlightVerificationStatus;
  flags: HighlightModerationFlag[];
  dropReason: HighlightDropReason | null;
};

export type HighlightRankingInput = {
  candidates: readonly HighlightStoredCandidate[];
  votes: readonly HighlightJurorVote[];
  minJudges: number;
  minMs: number;
  maxMs: number;
  timeline: HighlightTimeline;
  allowed: readonly HighlightCategory[];
};

export type HighlightPickRequest = {
  eligible: readonly HighlightScoredCandidate[];
  clipCount: number;
  durationMs: number;
};

export type HighlightPickResult = {
  chosen: HighlightScoredCandidate[];
  duplicates: ReadonlySet<string>;
};

/** One clip as selection stores it, with template text already in place. */
export type HighlightSelectedClip = HighlightSpan & {
  candidateId: string;
  rank: number;
  category: HighlightCategory;
  title: string;
  description: string;
  tags: string;
  explanation: Omit<HighlightClipExplanation, 'votes'>;
};

export type HighlightCandidateVerdict = HighlightSpan & {
  candidateId: string;
  category: HighlightCategory;
  finalScore: number | null;
  rank: number | null;
  details: HighlightCandidateDetails;
};

/** What building a clip's explanation and template text needs to know about the job. */
export type HighlightClipContext = {
  language: Locale;
  sourceTitle: string | null;
  brief: HighlightResearchBrief | null;
};
