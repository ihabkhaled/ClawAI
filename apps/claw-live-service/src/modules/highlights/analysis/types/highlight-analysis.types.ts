import type { HighlightCategory } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightObservationEvent } from '../../contracts/schemas/highlight-observation-event.schema';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import type { StageContext } from '../../contracts/types/highlight-stage.types';
import type { HighlightModelImage } from '../../contracts/types/highlight-model.types';
import type { highlightObserveReplySchema } from '../schemas/highlight-observe-reply.schema';
import type { HighlightSpeechProvider } from '../enums/highlight-speech-provider.enum';
import type { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import type {
  TranscribeFailedAttempt,
  TranscribeReply,
} from '../../../processing/types/processing.types';
import type {
  HighlightPause,
  HighlightWordStop,
} from '../../contracts/types/highlight-speech.types';

export type HighlightTimeRange = {
  startMs: number;
  endMs: number;
};

/** One sweep sheet as the SCAN unit stores it. */
export type HighlightStoredSheet = HighlightTimeRange & {
  relativePath: string;
  /** A decimal string: a unit result holds no BigInt. */
  bytes: string;
  sha256: string;
};

export type HighlightAudioChunk = HighlightTimeRange & {
  seq: number;
};

/** What one speech-to-text call cost the platform. */
export type HighlightTranscriptionCost = {
  key: string;
  provider: string;
  model: string | null;
  /** A decimal string, or null when unknown: unknown is not zero. */
  costMicroUsd: string | null;
  seconds: number;
  latencyMs: number;
};

/** One `highlight_provider_costs` row of a speech call. */
export type HighlightSpeechCostRow = HighlightTranscriptionCost & {
  /** False for a billed call that gave no transcript. */
  succeeded: boolean;
  /** A bounded estimate of a call that never answered. */
  estimated?: boolean;
  inputTokens?: number | null;
  outputTokens?: number | null;
};

/** One speech-to-text piece of a chunk. `seq` numbers its transcript row. */
export type HighlightTranscribedPiece = HighlightAudioChunk & {
  /** Cleaned; empty when nothing was said. */
  text: string;
  language: string | null;
  isLyric: boolean;
  /** Measured in the chunk's own audio; null when it could not be read. */
  pauses: HighlightPause[] | null;
  /** Inner full stops timed by forced alignment (ADR-247); absent when not aligned. */
  wordStops?: HighlightWordStop[];
  cost: HighlightTranscriptionCost;
};

export type HighlightTranscribeUnitResult = {
  pieces: HighlightTranscribedPiece[];
};

/** A piece of a chunk ready to send: its row number, its audio and the pauses inside it. */
export type HighlightSpeechPiece = HighlightAudioChunk & {
  wav: Buffer;
  pauses: HighlightPause[] | null;
};

/** One piece of a clip heard again: its number in the clip, its audio and the pauses inside it. */
export type HighlightClipPiece = HighlightTimeRange & {
  index: number;
  wav: Buffer;
  pauses: HighlightPause[] | null;
};

/** What speech-to-text answered for one piece; `result` is null unless it was heard. */
export type HighlightHeardPiece = {
  outcome: HighlightTranscriptionOutcome;
  result: HighlightTranscribedPiece | null;
};

export type HighlightSegmentRow = HighlightTimeRange & {
  seq: number;
  text: string;
  /** The stored Json of the measured pauses. */
  pauses?: unknown;
  /** The stored Json of the aligned full stops. */
  wordStops?: unknown;
};

/** The samples of a 16-bit PCM WAV. */
export type HighlightPcmAudio = {
  data: Buffer;
  sampleRate: number;
  channels: number;
};

/**
 * What the API role tells file-service about the speech (2026-12-13): the language the title's script
 * names, bounded plain-text background, and the admin's preferred speech models. Built only by the
 * gateway; the worker holds none of it. Every part is optional: none = the request as it was before.
 */
export type HighlightSpeechHints = {
  languageHint?: string;
  context?: string;
  models?: Array<{ provider: HighlightSpeechProvider; model: string }>;
};

export type HighlightTranscriptionOutcome =
  | { kind: HighlightTranscriptionOutcomeKind.OK; reply: TranscribeReply }
  | {
      kind:
        | HighlightTranscriptionOutcomeKind.TRANSIENT
        | HighlightTranscriptionOutcomeKind.REJECTED
        | HighlightTranscriptionOutcomeKind.BLOCKED
        | HighlightTranscriptionOutcomeKind.PROVIDER_REFUSED;
      /** Billed calls behind this refusal; absent when there were none. */
      failedAttempts?: TranscribeFailedAttempt[];
    };

/** One OBSERVE unit: one charge block, in whole source seconds. */
export type HighlightAnalysisBlock = {
  startSec: number;
  endSec: number;
};

/** A sweep sheet that can be read: its file, size and the source range its cells cover. */
export type HighlightReadableSheet = HighlightTimeRange & {
  path: string;
  bytes: number;
};

/** What one block's prompts are built from. Everything but the categories is untrusted. */
export type HighlightObserveMaterial = {
  categories: readonly HighlightCategory[];
  userNote: string | null;
  brief: HighlightResearchBrief | null;
  speech: readonly HighlightSegmentRow[];
  hints: readonly HighlightObservationEvent[];
};

/** One `highlight_observations` row. */
export type HighlightObservationRow = HighlightTimeRange & {
  unitKey: string;
  modelKey: string;
  summary: string;
  events: HighlightObservationEvent[];
};

export type HighlightObserveUnitResult = {
  rows: HighlightObservationRow[];
  sheetsTotal: number;
  sheetsViewed: number;
  /** Source milliseconds the viewed sheets cover: the share of the block that is charged. */
  coveredMs: number;
};

/** A second a local detector flagged. `strength` is 1..9. */
export type HighlightSignalFlag = {
  second: number;
  tag: string;
  strength: number;
};

/** What the viewer is asked for: one block's sheets and the material of its prompts. */
export type HighlightViewRequest = {
  ctx: StageContext;
  unitKey: string;
  material: HighlightObserveMaterial;
  sheets: readonly HighlightReadableSheet[];
  /** Aborts on lease loss, cancel, shutdown and at the block's own deadline. */
  signal: AbortSignal;
};

/** One request to the vision chain. */
export type HighlightSheetCall = {
  /** `<unitKey>#<batch>`: the request id and the observation row. */
  rowKey: string;
  batch: readonly HighlightReadableSheet[];
  images: readonly HighlightModelImage[];
};

export type HighlightObserveReply = z.infer<typeof highlightObserveReplySchema>;
