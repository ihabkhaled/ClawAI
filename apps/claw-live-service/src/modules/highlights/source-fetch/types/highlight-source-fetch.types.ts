import type { HighlightSourceFetchQuality } from '@claw/shared-types';

/** The settings in force, with the token opened. Exists only in the API role, only in memory. */
export type HighlightSourceFetchSettings = {
  apiToken: string;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutMs: number;
};

/** The stored row, token still sealed. */
export type HighlightStoredSourceFetchConfig = {
  enabled: boolean;
  apiTokenCipher: string | null;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutSeconds: number;
  updatedBy: string | null;
  updatedAt: Date;
};

/** Which paid call a daily count is for. */
export type HighlightSourceFetchCallKind = 'facts' | 'link';

/** What the facts actor says about one video. */
export type HighlightSourceFetchFacts = {
  videoId: string;
  title: string | null;
  durationMs: number;
  isLive: boolean;
  isPrivate: boolean;
  /** The tallest video format the answer lists at or below the quality in force; null when none is listed. */
  width: number | null;
  height: number | null;
  /** That format's stated size; null when not stated. */
  reportedBytes: number | null;
};

/** A temporary download link on the vendor's own host (valid about five minutes). */
export type HighlightSourceFetchLink = {
  url: string;
  /** The file extension the vendor names, lower case, without the dot (e.g. "mp4"). */
  extension: string;
  /** The quality asked for. */
  height: HighlightSourceFetchQuality;
};

/** The vendor account summary the admin test shows. Fixed fields only. */
export type HighlightSourceFetchAccount = {
  plan: string | null;
  creditLeftUsd: number | null;
};
