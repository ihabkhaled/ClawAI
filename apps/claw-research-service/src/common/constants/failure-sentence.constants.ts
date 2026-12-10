import { ResearchErrorCode } from '../enums/research-error-code.enum';

/**
 * What a user reads when a page or a provider failed. Fixed and host-free on purpose: warnings and
 * error messages are stored, returned to users and printed by chat outside the untrusted fence, so
 * no driver, network or provider text may reach them. Logs keep the raw text.
 */
export const FAILURE_SENTENCE_HTTP_PREFIX = 'The server answered HTTP ';
export const FAILURE_SENTENCE_UNREADABLE = 'It could not be processed.';
export const FAILURE_SENTENCE_UNREACHABLE = 'It could not be reached.';
export const FAILURE_SENTENCE_TIMEOUT = 'It did not answer in time.';
export const FAILURE_SENTENCE_NOT_ALLOWED = 'The address is not allowed.';
export const FAILURE_SENTENCE_TOO_LARGE = 'It is too large to read.';
export const FAILURE_SENTENCE_HUMAN_CHECK = 'The site asked for a human check.';

/** An error status in the raw text (`HTTP 404`). A 2xx or 3xx is not why it failed. */
export const FAILURE_HTTP_STATUS_PATTERN = /\bHTTP ([45]\d{2})\b/u;

/** Tried in this order after the HTTP status; the first match names the sentence. */
export const FAILURE_SENTENCE_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /private\/loopback|cloud-metadata|embedded credentials|unsupported protocol|invalid url|not allowed/iu,
    FAILURE_SENTENCE_NOT_ALLOWED,
  ],
  [/CAPTCHA|JS_CHALLENGE|human check/u, FAILURE_SENTENCE_HUMAN_CHECK],
  [/exceeds max size|too large/iu, FAILURE_SENTENCE_TOO_LARGE],
  [/timed? ?out|timeout|did not answer in time/iu, FAILURE_SENTENCE_TIMEOUT],
  [
    /fetch failed|connection (?:refused|reset|closed)|ECONN|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|socket|did not resolve|ROBOTS_UNREACHABLE|could not be reached/iu,
    FAILURE_SENTENCE_UNREACHABLE,
  ],
];

/** Exceptions whose `details.message` this service built from fixed text only. */
export const FIXED_REASON_ERROR_CODES: ReadonlySet<string> = new Set<string>([
  ResearchErrorCode.PLAN_FEATURE_DISABLED,
  ResearchErrorCode.SEARCH_FAILED,
  ResearchErrorCode.FETCH_HOST_BUSY,
]);
