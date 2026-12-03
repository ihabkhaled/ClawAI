import {
  FAILURE_SENTENCE_HTTP_PREFIX,
  FAILURE_SENTENCE_UNREADABLE,
} from '../constants/failure-sentence.constants';
import {
  STORED_EXTRACTION_PREFIX,
  STORED_EXTRACTION_SUFFIX,
  STORED_FALLBACK_MARKER,
  STORED_FIXED_PATTERNS,
  STORED_FIXED_REASONS,
  STORED_LATE_REASON_RULES,
  STORED_NESTED_WARNING,
  STORED_PROVIDER_FAILURE,
  STORED_REASON_RULES,
  STORED_REASON_WARNINGS,
  STORED_STATUS_RULES,
  STORED_TRACE_PAGE_LINE,
  STORED_TRACE_REASON_PHASE,
  STORED_TRACE_STATUS_TAG,
  STORED_TRACE_WARNINGS_MARKER,
  STORED_TRACE_WARNINGS_SEPARATOR,
  STORED_VALIDATION_FIXED,
  STORED_WITHHELD_MARKER,
} from '../constants/stored-failure-text.constants';
import { failureSentenceOf } from './describe-fetch-failure.utility';

function isFixed(text: string): boolean {
  return STORED_FIXED_REASONS.has(text) || STORED_FIXED_PATTERNS.some((rule) => rule.test(text));
}

function statusSentenceOf(raw: string): string | null {
  for (const [pattern, fallback] of STORED_STATUS_RULES) {
    const match = pattern.exec(raw);
    if (match !== null) {
      return `${FAILURE_SENTENCE_HTTP_PREFIX}${match[1] ?? fallback}.`;
    }
  }
  return null;
}

/** A stored reason as stored when it is fixed text, else the fixed text that says the same. */
function safeReason(reason: string): string {
  if (isFixed(reason)) {
    return reason;
  }
  const early = STORED_REASON_RULES.find(([pattern]) => pattern.test(reason));
  const said = early?.[1] ?? statusSentenceOf(reason);
  if (said !== null && said !== undefined) {
    return said;
  }
  const late = STORED_LATE_REASON_RULES.find(([pattern]) => pattern.test(reason));
  return late?.[1] ?? FAILURE_SENTENCE_UNREADABLE;
}

/** A stored `errorMessage`: a fixed sentence, a provider failure, or the sentence it stands for. */
export function safeFailureText(text: string): string {
  if (isFixed(text)) {
    return text;
  }
  const [, head, reason] = STORED_PROVIDER_FAILURE.exec(text) ?? [];
  return head === undefined || reason === undefined
    ? safeReason(text)
    : `${head}${safeReason(reason)}`;
}

function safeExtractionWarning(warning: string): string | null {
  if (
    !warning.startsWith(STORED_EXTRACTION_PREFIX) ||
    !warning.endsWith(STORED_EXTRACTION_SUFFIX)
  ) {
    return null;
  }
  const reason = warning.slice(STORED_EXTRACTION_PREFIX.length, -STORED_EXTRACTION_SUFFIX.length);
  return `${STORED_EXTRACTION_PREFIX}${safeReason(reason)}${STORED_EXTRACTION_SUFFIX}`;
}

function safeFallbackWarning(warning: string): string | null {
  const at = warning.lastIndexOf(STORED_FALLBACK_MARKER);
  if (at === -1 || !warning.includes(STORED_WITHHELD_MARKER)) {
    return null;
  }
  const end = at + STORED_FALLBACK_MARKER.length;
  return `${warning.slice(0, end)}${safeReason(warning.slice(end))}`;
}

/** A stored warning with any raw reason in it replaced; every other warning is fixed text. */
export function safeStoredWarning(warning: string): string {
  const [, nestedHead, nested] = STORED_NESTED_WARNING.exec(warning) ?? [];
  if (nestedHead !== undefined && nested !== undefined) {
    return `${nestedHead}${safeFailureText(nested)}`;
  }
  for (const rule of STORED_REASON_WARNINGS) {
    const [, head, reason] = rule.exec(warning) ?? [];
    if (head !== undefined && reason !== undefined) {
      return isFixed(warning) ? warning : `${head}${safeReason(reason)}`;
    }
  }
  return safeExtractionWarning(warning) ?? safeFallbackWarning(warning) ?? warning;
}

function safeTraceMessage(phase: string, status: string, message: string): string {
  const at = message.indexOf(STORED_TRACE_WARNINGS_MARKER);
  if (phase === 'search' && at !== -1) {
    const end = at + STORED_TRACE_WARNINGS_MARKER.length;
    const warnings = message.slice(end).split(STORED_TRACE_WARNINGS_SEPARATOR);
    return `${message.slice(0, end)}${warnings.map((w) => safeStoredWarning(w)).join(STORED_TRACE_WARNINGS_SEPARATOR)}`;
  }
  if (status !== 'warning' && status !== 'error') {
    return message;
  }
  const [, head, rest] = STORED_TRACE_PAGE_LINE.exec(message) ?? [];
  if (head !== undefined && rest !== undefined) {
    const tag = STORED_TRACE_STATUS_TAG.exec(rest)?.[0] ?? '';
    return `${head}${tag}${safeReason(rest.slice(tag.length))}`;
  }
  return STORED_TRACE_REASON_PHASE.test(phase) ? safeFailureText(message) : message;
}

/** One stored trace line; the same value back when it holds nothing raw (or is not a trace line). */
export function safeTraceEntry<T>(entry: T): T {
  if (typeof entry !== 'object' || entry === null) {
    return entry;
  }
  const { phase, status, message } = entry as {
    phase?: unknown;
    status?: unknown;
    message?: unknown;
  };
  if (typeof phase !== 'string' || typeof status !== 'string' || typeof message !== 'string') {
    return entry;
  }
  const safe = safeTraceMessage(phase, status, message);
  return safe === message ? entry : { ...entry, message: safe };
}

/** A stored row with its `errorMessage` made safe; the same row when there is nothing to replace. */
export function withSafeErrorMessage<T extends { errorMessage: string | null }>(row: T): T {
  if (typeof row.errorMessage !== 'string') {
    return row;
  }
  const errorMessage = safeFailureText(row.errorMessage);
  return errorMessage === row.errorMessage ? row : { ...row, errorMessage };
}

/** A search provider's stored health-check error, old raw ones included. */
export function safeProviderValidationError(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  return STORED_VALIDATION_FIXED.test(raw) ? raw : failureSentenceOf(raw);
}
