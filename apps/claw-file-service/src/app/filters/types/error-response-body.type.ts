export interface ErrorResponseBody {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  /** Only the internal chunk-transcription route: the provider calls the refusal was billed for. */
  failedAttempts?: unknown[];
  timestamp: string;
}
