// BASE_URL = '' means API_BASE_URL = '/api/v1' (relative). Browser sends
// to whichever host the page is on (claw.local, claw.example.com, an IP, etc.).
// Override with NEXT_PUBLIC_API_URL only if pointing to a remote backend.
const BASE_URL = process.env['NEXT_PUBLIC_API_URL'] ?? '';

export const API_BASE_URL = `${BASE_URL}/api/v1`;

/**
 * Paths that must never enter the token-refresh flow on a 401.
 *
 * The refresh flow ends, on failure, in `clearAuthStorage()` and a hard
 * redirect to `/login`. Two kinds of request must not hold that authority:
 *
 * - **The auth endpoints themselves.** A failed login retried through a
 *   refresh is a loop.
 * - **Telemetry ingest.** A log write is best-effort background traffic the
 *   user did not ask for. Letting one sign the user out — or, when a refresh is
 *   already in flight, letting a burst of them queue up and re-fire together —
 *   gives the least important request in the app the most destructive power.
 *   The ingest route is `@Public()`, so a 401 there means something is wrong
 *   with the proxy, not with the session.
 *
 * `/client-logs/batch` and NOT `/client-logs`: matching is by substring, and
 * the bare prefix would also cover the admin READ routes — `GET /client-logs`,
 * `/client-logs/stats`, `/client-logs/distinct` — which go through the same
 * client. Those are authenticated admin actions that SHOULD refresh; exempting
 * them would strand an admin on the log page behind a 401 that never retries.
 * The batch route is the only one the browser writes to.
 */
export const AUTH_REFRESH_EXEMPT_PATHS: ReadonlyArray<string> = [
  '/auth/login',
  '/auth/refresh',
  '/auth/web-session',
  '/client-logs/batch',
] as const;

/**
 * 5xx statuses whose machine `code` is kept (the MESSAGE is still replaced by
 * the generic one). 503 is "a dependency is temporarily down": the code is a
 * stable identifier such as ANTIVIRUS_UNAVAILABLE or TTS_UNAVAILABLE that the
 * UI translates into "try again in a minute" — dropping it left users with
 * "An unexpected server error occurred". Other 5xx codes stay suppressed.
 */
export const API_CODE_PASSTHROUGH_SERVER_STATUSES: ReadonlySet<number> = new Set([503]);

/** A FormData body goes out as a form, not as the client's default JSON; the browser adds the boundary. */
export const MULTIPART_FORM_HEADERS = { 'Content-Type': 'multipart/form-data' } as const;

/**
 * 4xx statuses of a chunk request that are still worth a retry: 408 (the request timed out on the way) and
 * 429 (a rate limiter said slow down). Every other 4xx is the server's answer about this request and a
 * retry sends the same bytes into the same refusal.
 */
export const CHUNK_RETRYABLE_CLIENT_STATUSES: ReadonlySet<number> = new Set([408, 429]);

/** The 4xx range: the server answered about this request, so its prose is not for a user. */
export const HTTP_CLIENT_ERROR_STATUS_MIN = 400;
export const HTTP_CLIENT_ERROR_STATUS_MAX = 499;

// invariant(wire): below the edge's read timeout for this route (210 s single server, 300 s distributed).
export const CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS = 180_000;
// invariant(wire): a single-request upload is scanned inside the same call, so it waits as long as chunked complete.
export const FILE_UPLOAD_TIMEOUT_MS = CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS;
