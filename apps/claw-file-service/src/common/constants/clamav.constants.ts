/**
 * ClamAV (clamd, port 3310) client tuning.
 *
 * clamd dies when the host runs short of memory, and a restarted clamd needs
 * ~60 s to load its signature database before it answers. Every upload inside
 * that window used to be rejected with `connect ECONNREFUSED <ip>:3310`.
 * A scan now retries transient connection errors with bounded exponential
 * backoff until this wall-clock deadline, then FAILS CLOSED: an unscanned file
 * is never accepted. See docs/11-runbooks/runbook-clamav-unreachable.md.
 *
 * Constants, not env vars: these are properties of clamd, not of a deployment.
 * The nginx `/api/v1/files` read timeout (150 s) must stay above the deadline.
 */
export const CLAMAV_SCAN_DEADLINE_MS = 90_000;

/** First retry waits this long; each later retry doubles it, up to the cap. */
export const CLAMAV_RETRY_BASE_DELAY_MS = 1_000;
export const CLAMAV_RETRY_MAX_DELAY_MS = 8_000;

/** One INSTREAM round trip (connect + send + verdict). A big file takes a while. */
export const CLAMAV_SCAN_SOCKET_TIMEOUT_MS = 30_000;

/** The health probe's `zPING` → `PONG`. Short: health must answer fast. */
export const CLAMAV_PING_TIMEOUT_MS = 2_000;

/**
 * After a scan has waited the whole deadline and clamd is still gone, further
 * scans inside this window try ONCE instead of waiting another deadline each.
 * Without it, expanding a 100-entry archive while clamd is down would hold the
 * request for 100 × 90 s.
 */
export const CLAMAV_FAIL_FAST_WINDOW_MS = 30_000;

/**
 * Socket error codes that mean "clamd is not answering right now" (restarting,
 * loading its database, container being recreated) rather than "this file is
 * bad". ENOTFOUND/EAI_AGAIN: the container is briefly gone from Docker DNS.
 */
export const CLAMAV_TRANSIENT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

/** clamd wire protocol (null-terminated `z` commands). */
export const CLAMAV_INSTREAM_COMMAND = 'zINSTREAM\0';
export const CLAMAV_PING_COMMAND = 'zPING\0';
export const CLAMAV_PONG_REPLY = 'PONG';

/** Error `code` a socket timeout / an empty reply is reported under. */
export const CLAMAV_TIMEOUT_ERROR_CODE = 'ETIMEDOUT';
export const CLAMAV_EMPTY_REPLY_ERROR_CODE = 'CLAMAV_EMPTY_REPLY';

/**
 * The check reason recorded when clamd could not be reached before the
 * deadline. Stable and host-free: it reaches logs, archive entry rows and,
 * on the other-checks-also-failed path, the client.
 */
export const ANTIVIRUS_UNAVAILABLE_REASON = 'antivirus_unavailable';

/** API error code + safe message for an upload refused because clamd is down. */
export const ANTIVIRUS_UNAVAILABLE_ERROR_CODE = 'ANTIVIRUS_UNAVAILABLE';
/** API error code of a file the security pipeline refused (name, magic bytes, archive shape, ClamAV). */
export const FILE_SECURITY_CHECK_FAILED_ERROR_CODE = 'FILE_SECURITY_CHECK_FAILED';
/** Name of the antivirus check in `FileSecurityCheckResult.checks` (its reason is never exposed). */
export const ANTIVIRUS_CHECK_NAME = 'antivirus_scan';
/** What the antivirus check says in a 422 message when it found something: the signature name stays in the log. */
export const ANTIVIRUS_FOUND_REASON = 'infected';

/** `reasonCodes` entry of a refusal whose only failing check is the scanner being unreachable. */
export const ANTIVIRUS_UNAVAILABLE_REASON_CODE = 'antivirus_unavailable';
/**
 * The reason prefix of a scan whose reply was neither OK nor FOUND (`ClamScanOutcome.UNEXPECTED`), and the
 * `reasonCodes` entry it gets INSTEAD of `antivirus_scan`: the file is not known to be infected, so a client must
 * not read it as infected. Never the reply text.
 */
export const ANTIVIRUS_UNEXPECTED_REASON_PREFIX = 'unexpected_response';
export const ANTIVIRUS_UNEXPECTED_RESPONSE_REASON_CODE = 'antivirus_unexpected_response';
export const ANTIVIRUS_UNAVAILABLE_MESSAGE =
  'The virus scanner is restarting. Please try again in a minute.';

/**
 * `POST /internal/files/scan-stream` (ADR-262 addendum, 2026-12-03): a body piped to clamd INSTREAM as it
 * arrives. A stream cannot be replayed, so none of the retry or fail-fast machinery above applies: clamd
 * not answering is `UNAVAILABLE` at once and the caller sends the file again.
 */
/** The whole stream scan, connect to verdict. ADR-259 measured 152 s for 2 GiB; 10 minutes is the ceiling. */
export const CLAMAV_STREAM_DEADLINE_MS = 600_000;
/** No byte moving either way for this long ends the scan (a sender that stalls, a clamd that stops reading). */
export const CLAMAV_STREAM_IDLE_TIMEOUT_MS = 60_000;
/** The TCP connect to clamd. */
export const CLAMAV_STREAM_CONNECT_TIMEOUT_MS = 5_000;
/** Largest INSTREAM frame written: a bigger piece of the body is split. */
export const CLAMAV_STREAM_FRAME_BYTES = 262_144;
/**
 * Error codes of a stream scan that are the CALLER's doing, not clamd's: the body was longer or shorter than it
 * declared, or the sender left. They are rethrown (a refusal or a vanished client), never turned into
 * `UNAVAILABLE`.
 */
export const CLAMAV_STREAM_TOO_LARGE_ERROR_CODE = 'CLAMAV_STREAM_TOO_LARGE';
export const CLAMAV_STREAM_SHORT_ERROR_CODE = 'CLAMAV_STREAM_SHORT';
export const CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE = 'CLAMAV_STREAM_SOURCE_CLOSED';
export const CLAMAV_STREAM_CALLER_ERROR_CODES: ReadonlySet<string> = new Set([
  CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
  CLAMAV_STREAM_SHORT_ERROR_CODE,
  CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE,
]);
/**
 * The check reason of a stream the scanner called infected, and of one it answered oddly. The scanner's own
 * words (a signature name, an error line) are never kept: they would reach a response or a log.
 */
export const ANTIVIRUS_STREAM_INFECTED_REASON = 'infected';

/**
 * The daily signature reload (and a clamd restart) makes clamd refuse connections for a few seconds.
 * Two grace periods ride it out; neither lets an unscanned byte through (rule 73), and both end at a
 * fixed deadline after which the scan is `UNAVAILABLE` and the upload is refused as before.
 *
 * - Health: a failed PING right after a PONG is reported as up for this long. A clamd that stays gone
 *   past it is reported down at once; the operator mail (ADR-268) still waits 10 minutes on top.
 * - Stream: a stream scan cannot be replayed once bytes are sent, but a connection REFUSED before the
 *   first byte can be tried again. It is, every `CLAMAV_STREAM_RECONNECT_DELAY_MS`, until this much time.
 */
export const CLAMAV_HEALTH_GRACE_MS = 20_000;
export const CLAMAV_STREAM_RECONNECT_GRACE_MS = 10_000;
export const CLAMAV_STREAM_RECONNECT_DELAY_MS = 1_000;
/**
 * Socket errors that mean the connection was never made, so no byte of a stream was read or sent and
 * trying again is safe. A timeout or a reset can come after bytes moved and is not in this set.
 */
export const CLAMAV_STREAM_NEVER_CONNECTED_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
]);
