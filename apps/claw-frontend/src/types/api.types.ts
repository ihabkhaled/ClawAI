import type { HttpMethod } from '@/enums';

export type ApiRequestConfig = {
  method: HttpMethod;
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string>;
};

export type ApiResponse<T> = {
  data: T;
  status: number;
};

export type ApiDownloadResponse = ApiResponse<Blob> & {
  /** Response headers by lower-case name. */
  headers: Readonly<Record<string, string>>;
};

export type ApiError = {
  message: string;
  status: number;
  errors?: Record<string, string[]>;
};

// Per-call request overrides for `apiClient.*`. Used by long-running endpoints
// (LLM generation) that need to opt out of the default 30s axios timeout.
// Pass `timeout: 0` to disable the client-side cutoff entirely.
export type ApiClientRequestOptions = {
  timeout?: number;
  signal?: AbortSignal;
  /** Extra request headers for a POST, e.g. `Idempotency-Key`. */
  headers?: Record<string, string>;
  /** Send and accept cookies even when the API is on another origin of the same site (POST only). */
  withCredentials?: boolean;
};

export type ApiClientDeleteOptions = {
  data?: unknown;
};
