import {
  API_CODE_PASSTHROUGH_SERVER_STATUSES,
  MULTIPART_FORM_HEADERS,
} from '@/constants/api.constants';
import { RETRY_AFTER_HEADER } from '@/constants/rate-limit.constants';
import { ApiErrorCode } from '@/enums/api-error-code.enum';
import { httpClient } from '@/lib/http-client';
import type {
  ApiClientDeleteOptions,
  ApiClientRequestOptions,
  ApiDownloadResponse,
  ApiResponse,
} from '@/types';
import { parseRetryAfterSeconds } from '@/utilities/rate-limit.utility';
import { toTextHeaders } from '@/utilities/response-headers.utility';
import { transportErrorText } from '@/utilities/transport-error-text.utility';

export class ApiClientError extends Error {
  status: number;
  errors?: Record<string, string[]>;
  // Backend BusinessException carries a machine-readable `code` (e.g.
  // PLAN_FEATURE_DISABLED, INSUFFICIENT_PERMISSIONS) so the FE can map a
  // specific error to a tailored UX (e.g. plan upgrade CTA) instead of a
  // generic toast.
  code?: string;
  // The `x-request-id` the service stamped on the response. Safe to show: it is
  // an opaque correlation id, and it is what lets support find the one log line
  // behind "it failed" when the body itself is deliberately generic.
  requestId?: string;
  // Seconds from the response's `Retry-After` header. Every 429 from the
  // sign-in / sign-up limiter sends it, so the UI can say "try again in N
  // minutes" instead of guessing (rules/58).
  retryAfterSeconds?: number;
  // ACCOUNT_BANNED only (ADR-200): when a timed ban ends (ISO-8601), and whether it never does.
  bannedUntil?: string | null;
  banPermanent?: boolean;
  // ACCOUNT_BANNED only (ADR-233): true for an automatic, temporary suspension. Never says why.
  autoSuspended?: boolean;
  // A file the file-service refused (422) or could not check (503), ADR-262: the stable names of the
  // checks that said so (`magic_bytes`, `antivirus_scan`, ...). Never a signature, a file name or text.
  reasonCodes?: string[];
  // The number behind a LIMIT_EXCEEDED refusal (a size in MB, a daily count).
  limit?: number;
  // FILE_ALLOWANCE_EXHAUSTED only: how much of `limit` is used, and what it counts over
  // (`DAY`, or `HOUR` for too many failed files).
  used?: number;
  window?: string;
  // REFUND_EXCEEDS_UNSPENT_CREDIT only: the highest refund, in the payment's minor units.
  max?: number;

  constructor(params: {
    message: string;
    status: number;
    errors?: Record<string, string[]>;
    code?: string;
    requestId?: string;
    retryAfterSeconds?: number;
    bannedUntil?: string | null;
    banPermanent?: boolean;
    autoSuspended?: boolean;
    reasonCodes?: string[];
    limit?: number;
    used?: number;
    window?: string;
    max?: number;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.errors = params.errors;
    this.code = params.code;
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.bannedUntil = params.bannedUntil;
    this.banPermanent = params.banPermanent;
    this.autoSuspended = params.autoSuspended;
    this.reasonCodes = params.reasonCodes;
    this.limit = params.limit;
    this.used = params.used;
    this.window = params.window;
    this.max = params.max;
  }
}

export const apiClient = {
  /**
   * `options.signal` is not decoration.
   *
   * TanStack's `invalidateQueries` defaults to `cancelRefetch: true`, so a tick
   * that lands while a fetch is in flight abandons it and starts another. Until
   * this forwarded the signal, "abandons" meant only that the result was
   * ignored - the original request stayed on the wire and completed. That is
   * why two identical `page=1&limit=50` responses arrived milliseconds apart.
   * `post` has accepted a signal all along; `get`, the one that refetches on a
   * timer, did not.
   */
  async get<T>(
    path: string,
    params?: Record<string, string>,
    options?: ApiClientRequestOptions,
  ): Promise<ApiResponse<T>> {
    try {
      const response = await httpClient.get<T>(path, { params, signal: options?.signal });
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  async getBlob(path: string): Promise<ApiResponse<Blob>> {
    try {
      const response = await httpClient.get<Blob>(path, { responseType: 'blob' });
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  /** A GET whose answer is a file, with the response headers (its name, "was it cut short"). */
  async getDownload(path: string): Promise<ApiDownloadResponse> {
    try {
      const response = await httpClient.get<Blob>(path, { responseType: 'blob' });
      return {
        data: response.data,
        status: response.status,
        headers: toTextHeaders(response.headers),
      };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  /** A POST whose answer is a file (an export); the body is JSON like any other POST. */
  async postBlob(path: string, body?: unknown): Promise<ApiResponse<Blob>> {
    try {
      const response = await httpClient.post<Blob>(path, body, { responseType: 'blob' });
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  async post<T>(
    path: string,
    body?: unknown,
    options?: ApiClientRequestOptions,
  ): Promise<ApiResponse<T>> {
    try {
      const response = await httpClient.post<T>(path, body, {
        timeout: options?.timeout,
        signal: options?.signal,
        // The client default is JSON, and axios turns a FormData into JSON when it sees that header.
        // Naming multipart makes it send the form as is; the browser then adds the boundary itself.
        ...(body instanceof FormData ? { headers: MULTIPART_FORM_HEADERS } : {}),
        // A caller's own headers (an idempotency key). Only JSON bodies pass them today.
        ...(options?.headers === undefined ? {} : { headers: options.headers }),
        ...(options?.withCredentials === undefined
          ? {}
          : { withCredentials: options.withCredentials }),
      });
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  /**
   * A POST whose body is raw bytes (a Blob) with the caller's own headers, e.g. an `audio/wav` chunk.
   * The explicit Content-Type replaces the JSON default, and axios passes a Blob through untouched.
   */
  async postRaw<T>(
    path: string,
    body: Blob,
    headers: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<ApiResponse<T>> {
    try {
      const response = await httpClient.post<T>(path, body, { headers, signal });
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  async put<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    try {
      const response = await httpClient.put<T>(path, body);
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  async patch<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    try {
      const response = await httpClient.patch<T>(path, body);
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },

  async delete<T>(path: string, options?: ApiClientDeleteOptions): Promise<ApiResponse<T>> {
    try {
      const response = options
        ? await httpClient.delete<T>(path, options)
        : await httpClient.delete<T>(path);
      return { data: response.data, status: response.status };
    } catch (error) {
      throw toApiClientError(error);
    }
  },
};

/** The `reasonCodes` of an error body when it is a list that holds strings, else undefined. */
function readReasonCodes(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const codes = value.filter((entry): entry is string => typeof entry === 'string');
  return codes.length > 0 ? codes : undefined;
}

/**
 * Sanitizes backend error responses so internal details are never exposed
 * to users. For 5xx (server) errors, a generic message is always used
 * regardless of what the backend returned, since those messages may
 * contain stack traces, SQL errors, or infrastructure details.
 */
function toApiClientError(error: unknown): ApiClientError {
  if (error && typeof error === 'object' && 'response' in error) {
    const axiosError = error as {
      response?: {
        status: number;
        headers?: Record<string, unknown>;
        data?: {
          message?: string;
          code?: string;
          errorCode?: string;
          errors?: Record<string, string[]>;
          bannedUntil?: string | null;
          banPermanent?: boolean;
          autoSuspended?: boolean;
          reasonCodes?: unknown;
          limit?: unknown;
          used?: unknown;
          window?: unknown;
          max?: unknown;
        };
      };
    };

    const status = axiosError.response?.status ?? 500;
    const isServerError = status >= 500;
    const rawRequestId = axiosError.response?.headers?.['x-request-id'];

    // 5xx codes are suppressed alongside details so we never leak internals via the `code` field
    // either — except a 503's, which is a stable "temporarily unavailable" identifier the UI translates.
    const code =
      isServerError && !API_CODE_PASSTHROUGH_SERVER_STATUSES.has(status)
        ? undefined
        : (axiosError.response?.data?.errorCode ?? axiosError.response?.data?.code);

    // A forced password change is handled by the portal (ADR-265): its sentence is never printed.
    const shownMessage =
      code === ApiErrorCode.PASSWORD_CHANGE_REQUIRED
        ? ''
        : (axiosError.response?.data?.message ?? 'An unexpected error occurred');

    return new ApiClientError({
      message: isServerError ? transportErrorText().server : shownMessage,
      status,
      errors: isServerError ? undefined : axiosError.response?.data?.errors,
      code,
      requestId:
        typeof rawRequestId === 'string' && rawRequestId.length > 0 ? rawRequestId : undefined,
      retryAfterSeconds: parseRetryAfterSeconds(axiosError.response?.headers?.[RETRY_AFTER_HEADER]),
      bannedUntil: isServerError ? undefined : axiosError.response?.data?.bannedUntil,
      banPermanent: isServerError ? undefined : axiosError.response?.data?.banPermanent,
      autoSuspended: isServerError ? undefined : axiosError.response?.data?.autoSuspended,
      // Stable names only: kept on a 4xx and on the 503 whose code passes through, like `code`.
      reasonCodes:
        isServerError && !API_CODE_PASSTHROUGH_SERVER_STATUSES.has(status)
          ? undefined
          : readReasonCodes(axiosError.response?.data?.reasonCodes),
      limit:
        !isServerError && typeof axiosError.response?.data?.limit === 'number'
          ? axiosError.response.data.limit
          : undefined,
      used:
        !isServerError && typeof axiosError.response?.data?.used === 'number'
          ? axiosError.response.data.used
          : undefined,
      window:
        !isServerError && typeof axiosError.response?.data?.window === 'string'
          ? axiosError.response.data.window
          : undefined,
      max:
        !isServerError && typeof axiosError.response?.data?.max === 'number'
          ? axiosError.response.data.max
          : undefined,
    });
  }
  return new ApiClientError({ message: transportErrorText().network, status: 0 });
}
