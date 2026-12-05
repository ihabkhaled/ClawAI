import type { HighlightErrorCode } from '@claw/shared-types';
import type { z } from 'zod';

import type { LivePlatform } from '../../../../generated/prisma';
import type {
  HighlightProbeInput,
  HighlightSourceProbe,
} from '../../contracts/types/highlight-media.types';
import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import type { highlightYtdlpProbeSchema } from '../schemas/highlight-ytdlp-probe.schema';

/** A pasted link the registry reads: its platform and the canonical URL we built. */
export type HighlightIdentifiedSource = {
  /** PRIVATE: the pasted link, normalized by the URL parser. */
  sourceUrl: string;
  platform: LivePlatform;
  watchUrl: string;
  sourceIdentity: string;
};

/** The port's input plus what the caller's policy refuses. */
export type HighlightProbeRequestInput = HighlightProbeInput & {
  deniedPlatforms: readonly string[];
  /** The YouTube switch is off: what was remembered while it was on is not answered. */
  youtubeBlocked?: boolean;
};

/** A source that was looked at, without a token: what the worker needs. */
export type HighlightInspectedSource = {
  source: HighlightIdentifiedSource;
  facts: HighlightProbeFacts;
  /** The size of the formats a download would pick, with the safety margin. */
  estimatedBytes: bigint;
};

export type HighlightDetailedProbe = {
  probe: HighlightSourceProbe;
  /** The size of the formats a download would pick, with the safety margin. */
  estimatedBytes: bigint;
};

/** What the probe output said about a finished video. */
export type HighlightProbeFacts = {
  durationMs: number;
  title: string | null;
  width: number | null;
  height: number | null;
  /** The site's size or bit rate for the chosen formats; null when it gives neither. */
  reportedBytes: number | null;
};

/** What the probe cache holds for one video: its facts, or why it could not be read. */
export type HighlightProbeCacheEntry =
  { ok: true; facts: HighlightProbeFacts } | { ok: false; code: HighlightErrorCode };

/** `needsDuration`: refused only because neither the page nor a measurement gave a length. */
export type HighlightProbeRefusal = {
  facts: null;
  errorCode: HighlightErrorCode;
  needsDuration?: boolean;
};

export type HighlightProbeParseResult =
  { facts: HighlightProbeFacts; errorCode: null; needsDuration?: false } | HighlightProbeRefusal;

/** The yt-dlp probe line, after the schema read it. */
export type HighlightProbeInfo = z.infer<typeof highlightYtdlpProbeSchema>;

export type HighlightPlaylistReply = {
  status: number;
  location: string | null;
  text: string | null;
};

export type HighlightMeasureRequest = {
  /** The run's own egress guard. */
  proxyUrl: string;
  watchUrl: string;
  /** The probe line yt-dlp printed. */
  output: string;
  signal?: AbortSignal;
};

export type HighlightDiskAssetBytes = {
  jobId: string;
  bytes: bigint;
};

export type HighlightDiskReservation = {
  jobId: string;
  reservedBytes: bigint;
};

export type HighlightDiskTotals = {
  /** Every job counts the larger of what it reserved and what it holds. */
  usedBytes: bigint;
  /** Reserved but not yet written: it will come out of today's free space. */
  unwrittenBytes: bigint;
};

export type HighlightDiskAdmission = {
  jobId: string;
  bytes: bigint;
  budgetBytes: bigint;
  minFreeBytes: bigint;
  freeBytes: bigint;
  reservations: readonly HighlightDiskReservation[];
  assets: readonly HighlightDiskAssetBytes[];
};

/** A closed or still open stretch of the source, in seconds from the start of the scanned range. */
export type HighlightTimeRange = {
  start: number;
  end: number | null;
};

/** The running totals of one second of the range. */
export type HighlightScanSecond = {
  motionSum: number;
  motionCount: number;
  loudnessSum: number;
  loudnessCount: number;
  cuts: number;
};

/** What the scan parser collected before it is folded into seconds. */
export type HighlightScanAccumulator = {
  seconds: HighlightScanSecond[];
  black: HighlightTimeRange[];
  frozen: HighlightTimeRange[];
  silent: HighlightTimeRange[];
  videoTime: number | null;
  audioTime: number | null;
  /** Time of the last video frame seen; null when none was decoded. */
  lastVideoTime: number | null;
};

export type HighlightScanParser = {
  push: (line: string) => void;
  /** One entry per second of the range, numbered from `firstSecond`. */
  signals: (firstSecond: number) => HighlightSignalSecond[];
  /** Milliseconds of the range the video decode reached. */
  coveredMs: () => number;
};

/** A sheet as a SCAN unit result stores it. */
export type HighlightStoredSheet = {
  index: number;
  startMs: number;
  endMs: number;
  relativePath: string;
  bytes: string;
  sha256: string;
};

export type HighlightFfmpegRun = {
  args: readonly string[];
  timeoutMs: number;
  signal: AbortSignal;
  stallTimeoutMs?: number;
  onStderrLine?: (line: string) => void;
};

export type HighlightDownloadAttempt = {
  directory: string;
  /** The file yt-dlp said it wrote, inside `directory`; null when it wrote none. */
  file: string | null;
  exitCode: number | null;
  errorLines: readonly string[];
  /** The egress guard refused an inside destination during the run. */
  refusedInside: boolean;
};

export type HighlightWatchdogLimits = {
  maxBytes: bigint;
  minFreeBytes: bigint;
};

/** What the download watchdog saw at one tick. */
export type HighlightWatchdogSample = {
  directoryBytes: bigint;
  wireBytes: bigint;
  freeBytes: bigint | null;
  now: number;
};

export type HighlightWatchdogState = {
  progressKey: string;
  progressAt: number;
};

export type HighlightWatchdogVerdict = {
  state: HighlightWatchdogState;
  errorCode: HighlightErrorCode | null;
};
