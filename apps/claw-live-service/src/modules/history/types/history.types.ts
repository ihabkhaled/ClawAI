import type {
  LiveFeedEventKind,
  LiveHighlightType,
  LiveMode,
  LiveSessionState,
  LiveSourceKind,
} from '../../../generated/prisma';

export type HistoryCursor = { at: string; id: string };

export type HistorySessionView = {
  id: string;
  runId: string | null;
  streamId: string;
  title: string | null;
  sourceKind: LiveSourceKind;
  /** Null unless the source is public or the caller's own private one. */
  sourceUrl: string | null;
  mode: LiveMode;
  language: string;
  state: LiveSessionState;
  startedAt: string;
  detachedAt: string | null;
  billedSeconds: number;
  /** A one-click video summary: its card times are offsets from mediaStartAt, not wall-clock times. */
  summary: boolean;
  /** Epoch ms of the video's start for a summary session (the run start), else null. */
  mediaStartAt: number | null;
};

export type HistoryPage<T> = { items: T[]; nextCursor: string | null };

export type HistoryEventView = {
  id: string;
  eventKey: string | null;
  kind: LiveFeedEventKind;
  highlightType: LiveHighlightType | null;
  startAt: number;
  endAt: number | null;
  importance: number;
  confidence: number | null;
  title: string;
  body: string;
  evidence: unknown;
  version: number;
  translated: boolean;
};

export type HistoryVersionView = {
  version: number;
  title: string;
  body: string;
  createdAt: string;
};

export type CoverageInterval = {
  id: string;
  fromAt: bigint;
  toAt: bigint;
  endsInGap: boolean;
};

export type StoredEventRow = {
  id: string;
  eventKey: string;
  kind: LiveFeedEventKind;
  highlightType: LiveHighlightType | null;
  startAt: bigint;
  endAt: bigint | null;
  importance: number;
  confidence: number | null;
  title: string;
  body: string;
  evidence: unknown;
  version: number;
};

export type StoredTranslation = {
  targetId: string;
  sourceVersion: number;
  title: string | null;
  text: string;
};

export type ExportDocument = {
  sessionId: string;
  title: string | null;
  sourceKind: LiveSourceKind;
  sourceUrl: string | null;
  startedAt: Date;
  /** A one-click summary's video second 0 (its run's start); times then read as video offsets. */
  videoStartMs: number | null;
  language: string;
  events: HistoryEventView[];
  captions: ExportCaption[];
  captionsTruncated: boolean;
  truncated: boolean;
};

/** One spoken line the viewer watched, translated into their language when a translation exists. */
export type ExportCaption = { startAt: number; text: string };

export type ExportLabels = {
  liveSession: string;
  source: string;
  started: string;
  language: string;
  timeRange: string;
  noCards: string;
  summary: string;
  context: string;
  highlights: string;
  timeline: string;
  captions: string;
  gap: string;
  truncated: string;
  captionsCut: string;
};

export type ExportEntry =
  | { kind: 'card'; time: string | null; title: string; body: string }
  | { kind: 'line'; time: string; text: string }
  | { kind: 'note'; text: string };

export type ExportSection = { title: string; entries: ExportEntry[] };

export type CaptionRow = { id: string; startAt: bigint; text: string; language: string | null };

export type SessionRowWithStream = {
  id: string;
  userId: string;
  runId: string | null;
  streamId: string;
  mode: LiveMode;
  language: string;
  state: LiveSessionState;
  startedAt: Date;
  createdAt: Date;
  detachedAt: Date | null;
  billedSeconds: number;
  summary: boolean;
  run: { startedAt: Date } | null;
  stream: {
    title: string | null;
    sourceKind: LiveSourceKind;
    sourceUrl: string;
    accessScope: string;
  };
};

export type ExportedFile = { body: Buffer; mimeType: string; fileName: string };
