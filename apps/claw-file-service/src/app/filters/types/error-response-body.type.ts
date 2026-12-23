/**
 * The server-owned figures a refused registry-setting write carries (rule 76): the bounds the value broke and the
 * current version on a stale write. Numbers or decimal text (a bigint setting travels as text).
 */
export interface SettingsErrorDetails {
  min?: number | string | null;
  max?: number | string | null;
  currentVersion?: number;
}

export interface ErrorResponseBody extends SettingsErrorDetails {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  /** Only the internal chunk-transcription route: the provider calls the refusal was billed for. */
  failedAttempts?: unknown[];
  /** A file the security pipeline refused (422) or could not check (503): the stable check names, never text. */
  reasonCodes?: string[];
  /** Beside a 503 of the scanner: it was away and never got the file. Says whose fault it was, not what to do. */
  scannerNeverReached?: true;
  timestamp: string;
}
