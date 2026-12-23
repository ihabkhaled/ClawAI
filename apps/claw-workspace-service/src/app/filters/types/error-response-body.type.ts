/** The only figures of an exception's `details` a client gets (`public-error-details.utility.ts`). */
export type PublicErrorDetails = {
  /** A refused registry-setting write (rule 76): the bounds it broke, the current version when stale. */
  min?: number | string | null;
  max?: number | string | null;
  currentVersion?: number;
  /** A refused file delivery: the number it broke, and the window of a rate limit. */
  limit?: number;
  windowSeconds?: number;
};

export type ErrorResponseBody = PublicErrorDetails & {
  statusCode: number;
  message: string;
  code?: string;
  errors?: unknown[];
  timestamp: string;
};
