import { redactText } from '../explorer/export-redact';

/** Longer input is cut before redaction, so hostile text cannot make a message slow to build. */
const MAX_INPUT = 4_000;

/** One line of request-derived text: secrets removed, control characters flattened, length capped. */
export function safeText(text: string, max = 300): string {
  const flat = redactText(text.slice(0, MAX_INPUT)).replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ');
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
