export interface ErrorResponseBody {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  /** Only the internal chunk-transcription route: the provider calls the refusal was billed for. */
  failedAttempts?: unknown[];
  /** A file the security pipeline refused (422) or could not check (503): the stable check names, never text. */
  reasonCodes?: string[];
  timestamp: string;
}
