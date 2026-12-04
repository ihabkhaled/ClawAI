import type { HighlightErrorCode } from '@claw/shared-types';

/** The container family a downloaded source's first bytes claim. */
export type HighlightSourceContainer = 'ISO_BMFF' | 'EBML' | 'MPEG_TS' | 'FLV';

/** What a scan needs of a file: its size and the most it may be (the upload claim has both). */
export type HighlightScanTarget = { sizeBytes: bigint; maxBytes: bigint };

/** A queued check as the worker claims it: the row's facts and the limits the API stored with it. */
export type HighlightUploadClaim = {
  id: string;
  sizeBytes: bigint;
  maxSeconds: number;
  maxHeight: number;
  maxBytes: bigint;
  /** The lease generation this claim won: every write of the check names it. */
  generation: number;
  attempts: number;
  queuedAt: Date;
};

/** The columns the claim statement returns. */
export type HighlightUploadClaimRow = {
  id: string;
  size_bytes: bigint;
  check_max_seconds: number;
  check_max_height: number;
  check_max_bytes: bigint;
  check_generation: number;
  check_attempts: number;
  check_queued_at: Date;
};

/** What a clean check measured. */
export type HighlightUploadPassed = {
  durationMs: number;
  width: number | null;
  height: number | null;
  sha256: string;
};

/** How one run of the check ended. */
export type HighlightUploadCheckOutcome =
  | { kind: 'PASSED'; facts: HighlightUploadPassed }
  | { kind: 'REFUSED'; code: HighlightErrorCode }
  /** The scanner gave no verdict: tried again later, refused after the window. */
  | { kind: 'RETRY' }
  /** The row is no longer being checked (cancelled, removed, another claim): write nothing. */
  | { kind: 'DROPPED' };

/** What the scanner said about a whole file. The signature is never kept. */
export type HighlightClamdVerdict =
  { kind: 'CLEAN'; sha256: string; bytes: bigint } | { kind: 'INFECTED' };

/** Where clamd listens. The timeouts default to the constants; a spec shortens them. */
export type HighlightClamdEndpoint = {
  host: string;
  port: number;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  sendTimeoutMs?: number;
  verdictTimeoutMs?: number;
};

/** What clamd said about itself, as the worker writes it. */
export type HighlightScannerProbe = {
  reachable: boolean;
  signatureVersion: number | null;
  signatureBuiltAt: Date | null;
};

/** The stored row, as the API role reads it. */
export type HighlightScannerHealthRecord = {
  reachable: boolean;
  signatureBuiltAt: Date | null;
  checkedAt: Date;
};

export type HighlightScannerHealthRow = {
  reachable: boolean;
  signature_built_at: Date | null;
  checked_at: Date;
};

export type HighlightScannerDependencyState = 'up' | 'down' | 'disabled';

/** The part of live-service's `/health` body that health-service turns into the scanner's status component. */
export type HighlightScannerHealthReport = {
  services?: {
    highlightClamav: HighlightScannerDependencyState;
    highlightClamavSignatures: HighlightScannerDependencyState;
  };
  scannerSignatureAgeSeconds?: number;
};

export type HighlightScannerHealthOptions = { production: boolean; scanSkipped: boolean };

/** What the worker logs on a change. */
export type HighlightScannerCondition = 'ok' | 'unreachable' | 'stale-signatures';
