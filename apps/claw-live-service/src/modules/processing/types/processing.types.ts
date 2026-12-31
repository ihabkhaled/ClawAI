import type { HighlightProviderAnswer } from '../../highlights/models/types/highlight-models.types';
import type { z } from 'zod';

import type { LiveChunkOutcome } from '../../../common/enums/live-chunk-outcome.enum';
import type { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import type {
  LiveHighlightType,
  LiveMode,
  LivePipelineStage,
  LiveRunStatus,
  LiveSourceKind,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import type { LiveModelRef } from '../../policy/types/live-policy.types';
import type {
  reportMomentsReplySchema,
  reportOverviewReplySchema,
  summaryReplySchema,
  transcribeFailedAttemptSchema,
  transcribeReplySchema,
  transcribeWordSchema,
} from '../schemas/processing.schemas';
import type { LiveStreamEvent } from '../../realtime/types/live-stream-event.types';
import type { ResolvedPull } from '../../sources/types/server-pull.types';

/** The fencing token a worker holds for one claimed run (section 3). */
export interface RunLease {
  runId: string;
  generation: number;
}

/** Interactive-transaction client handed to a fenced write. */
export type FencedTx = PrismaSession;

export interface ClaimedRunRow {
  id: string;
  generation: number;
}

/** Everything a RunWorker needs about its run and source. */
export interface WorkerContext {
  lease: RunLease;
  streamId: string;
  mode: LiveMode;
  sourceKind: LiveSourceKind;
  sourceUrl: string;
  declaredHost: string | null;
  startedAt: Date;
}

/** What ending a run needs of it: no source, so a run no worker was built for can end too. */
export type RunEndContext = Pick<WorkerContext, 'lease' | 'streamId' | 'startedAt'>;

export interface TranscriptLine {
  /** LiveTranscriptSegment.id (the translation cache target). */
  id: string;
  seq: number;
  startAt: number;
  endAt: number;
  text: string;
  language: string | null;
}

export interface OpenCard {
  id: string;
  eventKey: string;
  title: string;
  body: string;
  version: number;
  startAt: number;
  importance: number;
}

export interface RememberedHighlight {
  type: LiveHighlightType;
  text: string;
  at: number;
}

export interface VisualNote {
  at: number;
  description: string;
}

/** A worker's short-term memory (section 4): never the whole stream. */
export interface RunMemory {
  workingSummary: string;
  openCard: OpenCard | null;
  recent: TranscriptLine[];
  /** Transcript media ms accumulated since the last summary call. */
  pendingTranscriptMs: number;
  /** First line after the last summary call: where a new topic card starts. */
  pendingFirst: TranscriptLine | null;
  lastSpeechEndAt: number | null;
  lastMediaAt: number | null;
  lastSummaryWallAt: number;
  lastSnapshotWallAt: number;
  highlights: RememberedHighlight[];
  visualNotes: VisualNote[];
  processedMs: number;
  vision: VisionState;
  /** Last spoken language the run detected; a Latin line with no reported language inherits it. */
  spokenLanguage: string | null;
  /** Web search results the summarizer asked for, newest last (bounded). */
  webNotes: WebNote[];
  research: ResearchState;
  /** When the context card was last built and how much speech it read. */
  contextBrief: { lastWallAt: number; sourceChars: number };
}

/** One web search result the summarizer reads as context (title + snippet + host, never a URL). */
export interface WebNote {
  query: string;
  title: string;
  snippet: string;
  host: string;
}

export interface ResearchState {
  lastWallAt: number;
  count: number;
  /** Lower-cased queries already searched in this run, so a repeat is skipped. */
  queries: string[];
  /** Lyric searches the service started itself because sung lines were not placed yet. */
  lyricSearches: number;
}

export interface VisionState {
  lastSampleWallAt: number;
  lastKeptWallAt: number;
  lastThumb: Buffer | null;
}

export interface AudioChunk {
  wav: Buffer;
  startAt: number;
  endAt: number;
}

export interface PlaylistSegment {
  uri: string;
  sequence: number;
  durationMs: number;
  programDateMs: number | null;
}

export interface PlaylistVariant {
  uri: string;
  bandwidth: number;
  /** EXT-X-STREAM-INF carries a RESOLUTION (an audio-only rendition has none). */
  hasVideo: boolean;
}

/** A server-pulled platform stream: its CDN host suffixes and a fresh-playlist resolver. */
export interface ServerPullSource {
  /** The stream's playlist and CDN host suffixes (`fresh` = a new token), or null when offline. */
  resolve: (fresh: boolean) => Promise<ResolvedPull | null>;
}

export interface ParsedPlaylist {
  segments: PlaylistSegment[];
  variants: PlaylistVariant[];
  endList: boolean;
  mapUri: string | null;
}

export interface ChunkPoll {
  chunks: AudioChunk[];
  ended: boolean;
  /** Most recent media segment on disk (for a vision frame), or null. */
  latestSegmentFile: string | null;
  /** Recorded videos: seconds of the video transcribed so far (written to the run for billing). */
  mediaSeconds?: number;
}

/** Where a RunWorker gets its audio: the HLS/fixture puller or the browser-capture queue. */
export interface RunChunkSource {
  poll(): Promise<ChunkPoll>;
  dispose(): Promise<void>;
}

export type TranscribeReply = z.infer<typeof transcribeReplySchema>;
export type TranscribeFailedAttempt = z.infer<typeof transcribeFailedAttemptSchema>;
/** One word of a transcript with its time, from a vendor that gives word times. */
export type TranscribeWord = z.infer<typeof transcribeWordSchema>;

/** What a refused `transcribe-chunk` answer says: whether it is permanent, and what it cost. */
export interface TranscribeRefusal {
  isBlocked: boolean;
  isPermanent: boolean;
  /** No provider will answer until an admin fixes its key or credit. */
  isProviderRefused: boolean;
  failedAttempts: TranscribeFailedAttempt[];
}

/** One try of a chunk. */
export interface TranscribeTry {
  reply: TranscribeReply | null;
  isPermanent: boolean;
  failedAttempts: TranscribeFailedAttempt[];
}

/** A chunk after every try: the reply (null when none), and every billed call that gave nothing. */
export interface TranscribeAttempts {
  reply: TranscribeReply | null;
  failedAttempts: TranscribeFailedAttempt[];
}
export type SummaryReply = z.infer<typeof summaryReplySchema>;

export interface ModelRequest {
  system: string;
  user: string;
  maxTokens: number;
  imageJpegBase64?: string;
}

export interface ModelReply {
  content: string;
  connector: string;
  model: string;
  latencyMs: number;
  /**
   * What the platform paid for this chain call: every billed attempt, the ones before this reply
   * included, hidden thinking counted. 0 when nothing was billed or no price is known.
   */
  costMicroUsd: number;
}

/** One answered model call as its transport read it: the text and the tokens the provider states. */
export type LiveModelAnswer = HighlightProviderAnswer;

export type LiveModelUsage = Pick<
  LiveModelAnswer,
  'inputTokens' | 'outputTokens' | 'unreportedOutputTokens'
>;

export interface ConnectorConfig {
  apiKey: string;
  baseUrl: string;
}

export interface RunStatusSnapshot {
  status: LiveRunStatus;
}

export interface CardTranslationTarget {
  id: string;
  title: string;
  body: string;
  version: number;
  startAt: number;
  language: string | null;
}

export interface ChunkResult {
  outcome: LiveChunkOutcome;
  line: TranscriptLine | null;
}

/** A card the summarizer changed, to be translated for the run's viewer languages. */
export interface ChangedCard {
  target: CardTranslationTarget;
  type: LiveStreamEventType;
}

export interface ProviderCostInput {
  idempotencyKey: string;
  runId: string;
  stage: LivePipelineStage;
  provider: string;
  model: string | null;
  units?: number;
  costMicroUsd?: number;
  latencyMs?: number | null;
  succeeded: boolean;
  /** The cost is a bounded estimate of a call that never answered. */
  estimated?: boolean;
}

/** The transcript span a summary call covered. */
export interface SummarySpan {
  first: TranscriptLine;
  last: TranscriptLine;
}

export interface CardOutcome {
  open: OpenCard;
  closed: OpenCard | null;
  events: LiveStreamEvent[];
  changed: LiveStreamEventType[];
}

export interface HighlightOutcome {
  events: LiveStreamEvent[];
  remembered: RememberedHighlight[];
  /** New highlights, sent for translation once the commit lands. */
  targets: Omit<CardTranslationTarget, 'language'>[];
}

/** How a RECORDED run reads its video. */
export interface RecordedSourceOptions {
  /** The canonical watch URL stored on the stream (never the raw paste). */
  watchUrl: string;
  /** A one-click "Summarize video" run: no pacing, 30 s pieces. */
  summary: boolean;
  /**
   * True while a viewer of the run is billable (ACTIVE or GRACE) and, for a summary, billed up to
   * within SUMMARY_MAX_UNBILLED_SECONDS of `positionSeconds`.
   */
  canAdvance: (positionSeconds: number) => Promise<boolean>;
}

/** The main model chain and the 1..3 extra agents of the active policy (draft then merge). */
export interface LiveCouncilChains {
  main: readonly LiveModelRef[];
  council: readonly LiveModelRef[];
}

/** One timestamped line of the video report: seconds from the start of the video. */
export interface ReportMoment {
  atSeconds: number;
  text: string;
}

/** One part of the transcript the report covers in one model call, in video seconds. */
export interface ReportWindow {
  fromSeconds: number;
  toSeconds: number;
  lines: TranscriptLine[];
}

/** What the report body is built from. */
export interface ReportContent {
  summary: string;
  chapters: ReportMoment[];
  moments: ReportMoment[];
  quotes: ReportMoment[];
}

/** Section headings of the report body in one language. */
export interface ReportSectionLabels {
  summary: string;
  chapters: string;
  moments: string;
  quotes: string;
}

/** One on-screen note of the run, in video seconds. */
export interface ReportVisualNote {
  atSeconds: number;
  text: string;
}

/** What one report part is written from, besides its transcript window. */
export interface ReportPartInput {
  origin: number;
  language: string;
  visuals: readonly ReportVisualNote[];
  memory: RunMemory;
}

/** The moments and quotes one part produced. */
export interface ReportPart {
  moments: ReportMoment[];
  quotes: ReportMoment[];
}

/** The overview reply of the report, chapters in video seconds. */
export interface ReportOverview {
  title: string;
  summary: string;
  chapters: ReportMoment[];
}

export type ReportMomentsReply = z.infer<typeof reportMomentsReplySchema>;
export type ReportOverviewReply = z.infer<typeof reportOverviewReplySchema>;
