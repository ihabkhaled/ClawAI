// Deadlines of a speech-to-text call, and how a call that never answered is read (2026-12-01
// follow-up of the speech cost work). Declaration ownership: rules/12.
//
// Design record: a platform-paid chunk's caller waits for a limited time (Live 20 s, Highlight
// 60 s) while the provider timeout is 120 s, so callers gave up first and nobody counted the call.
// The caller now states its patience, every provider call of the walk ends a margin before it, and
// the outcome always reaches whoever books it: the caller when it is still there, this service when
// it has left.

/** How long the caller will wait for the chunk route, in ms. A header, so an older service ignores it. */
export const TRANSCRIBE_CALLER_TIMEOUT_HEADER = 'x-caller-timeout-ms';
/** A stated patience outside these bounds is ignored: the payer's own applies. */
export const TRANSCRIBE_CALLER_TIMEOUT_MIN_MS = 5_000;
export const TRANSCRIBE_CALLER_TIMEOUT_MAX_MS = 150_000;
export const TRANSCRIBE_CALLER_TIMEOUT_PATTERN = /^\d{1,6}$/u;
/** Kept back from the caller's patience to price the walk (a rate lookup is 2 s at most) and answer. */
export const TRANSCRIBE_REPLY_MARGIN_MS = 3_000;
/** A provider call with less time than this is money spent on an answer that cannot arrive. */
export const TRANSCRIBE_MIN_PROVIDER_CALL_MS = 3_000;

/** The request was sent and the connection died before an answer: the provider may have billed it. */
export const TRANSCRIPTION_CONNECTION_LOST_ERROR_CODES: readonly string[] = Object.freeze([
  'ECONNRESET',
  'EPIPE',
  // axios: the response stream broke. An error STATUS also carries a response and is not this.
  'ERR_BAD_RESPONSE',
]);
/** axios's code for a request aborted by the caller's own signal. */
export const TRANSCRIPTION_ABORTED_ERROR_CODE = 'ERR_CANCELED';
/** `error.cause.syscall` of a failure to connect: nothing was sent. */
export const TRANSCRIPTION_CONNECT_SYSCALL = 'connect';
