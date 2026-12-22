import type { HighlightSessionResultKind } from '../enums/highlight-session-result-kind.enum';
import type { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import type { HighlightRemoteVideo, HighlightYoutubeResult } from './highlight-google.types';
import type { HighlightPublicationFence, HighlightUploadRow } from './highlight-publication.types';
import type { HighlightPublishingGate } from './highlight-youtube-account.types';

export type HighlightAccessTokenResult = HighlightYoutubeResult<string>;

export type HighlightUploadSessionInput = {
  sessionUrl: string;
  totalBytes: number;
  /** The bytes stored so far, kept while a resumed run asks where to continue. */
  savedBytes: number;
  /** An earlier run may have sent the last chunk: only YouTube knows what happened. */
  finalDispatched: boolean;
  /** False for a session just opened; otherwise YouTube is asked where to continue. */
  resume: boolean;
  /**
   * Asked before any bytes are sent. False when a check refused: the caller has then settled the
   * upload itself.
   */
  maySend: () => Promise<boolean>;
  /** Null when the clip file is gone or has another size. */
  readChunk: (start: number, end: number) => Promise<Uint8Array<ArrayBuffer> | null>;
  accessToken: (forceRefresh: boolean) => Promise<HighlightAccessTokenResult>;
  /**
   * Stores the bytes YouTube holds and renews the lease; false when the lease is lost. The value
   * equals `totalBytes` only while the last chunk may be on its way, and it is stored BEFORE that
   * chunk is sent.
   */
  saveProgress: (bytesSent: number) => Promise<boolean>;
  keepGoing: () => Promise<boolean>;
  /**
   * Asked when YouTube says the upload is incomplete: true ends the session as expired, so a new one
   * is opened. A scheduled upload past its time does this (ADR-313).
   */
  mustRestart: () => boolean;
  signal: AbortSignal;
};

export type HighlightSessionResult =
  | { kind: HighlightSessionResultKind.COMPLETED; video: HighlightRemoteVideo }
  | { kind: HighlightSessionResultKind.FAILED; failure: HighlightYoutubeFailure }
  | {
      kind:
        | HighlightSessionResultKind.EXPIRED
        | HighlightSessionResultKind.OUTCOME_UNKNOWN
        | HighlightSessionResultKind.INTERRUPTED
        | HighlightSessionResultKind.STOPPED
        | HighlightSessionResultKind.LEASE_LOST
        | HighlightSessionResultKind.ASSET_MISSING
        | HighlightSessionResultKind.REFUSED;
    };

/** The mutable position of one run over a session. */
export type HighlightSessionCursor = {
  offset: number;
  finalDispatched: boolean;
  /** The bytes last stored. */
  saved: number;
  /** True when the next request only asks YouTube where the upload stands. */
  asking: boolean;
  failures: number;
  stalls: number;
  refreshed: boolean;
};

/** One claimed publication while a replica works on it. */
export type HighlightUploadRun = {
  row: HighlightUploadRow;
  fence: HighlightPublicationFence;
  gate: HighlightPublishingGate;
  signal: AbortSignal;
};

export type HighlightUploadFile = {
  relativePath: string;
  totalBytes: number;
};

export type HighlightOpenedSession = {
  sessionUrl: string;
  /** False for a session just created. */
  resume: boolean;
};
