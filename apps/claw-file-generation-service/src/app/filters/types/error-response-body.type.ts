/**
 * What a refusal may carry: the bounds of a setting write (rule 76), or how much of a limit is used and the
 * `window` it counts over (`DAY`, `HOUR`).
 */
export interface RefusalDetails {
  used?: number;
  limit?: number;
  window?: string;
  min?: number | string | null;
  max?: number | string | null;
  currentVersion?: number;
}

export interface ErrorResponseBody extends RefusalDetails {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  timestamp: string;
}
