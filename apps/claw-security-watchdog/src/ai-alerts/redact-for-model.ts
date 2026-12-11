import { redactText } from '../explorer/export-redact';

/** Bounded repetitions only: every pattern runs on text an attacker chose. */
const EMAIL = /[A-Za-z0-9._%+-]{1,64}(?:@|%40)[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/giu;
// eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded; timed in the spec.
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/gu;
// eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded; timed in the spec.
const IPV6 = /\b(?:[0-9a-f]{1,4}:){2,7}(?::?[0-9a-f]{1,4}){0,6}|::(?:[0-9a-f]{1,4}:?){1,7}/giu;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu;
/** Phone, card and account numbers, written with or without separators. */
// eslint-disable-next-line security/detect-unsafe-regex -- every repetition is bounded; timed in the spec.
const LONG_NUMBER = /\+?\d(?:[ .-]?\d){8,22}/gu;
/** A run this long with both letters and digits is a key, a token or a hash, not a word. */
const LONG_TOKEN = /[A-Za-z0-9_-]{24,512}/gu;
/** Control and invisible formatting characters (line breaks, bidirectional overrides, zero width). */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

function maskToken(run: string): string {
  return /\d/u.test(run) && /[A-Za-z]/u.test(run) ? '[TOKEN]' : run;
}

/**
 * What may leave for a model: secrets, personal data and addresses removed, one line, no angle
 * brackets (the prompt marks untrusted text with them), capped.
 */
export function redactForModel(text: string, max: number): string {
  const cleaned = redactText(text.slice(0, max * 4))
    .replace(EMAIL, '[EMAIL]')
    .replace(UUID, '[ID]')
    .replace(IPV4, '[IP]')
    .replace(IPV6, '[IP]')
    .replace(LONG_NUMBER, '[NUMBER]')
    .replace(LONG_TOKEN, maskToken)
    .replace(CONTROL, ' ')
    .replaceAll('<', '(')
    .replaceAll('>', ')');
  return cleaned.length > max ? `${cleaned.slice(0, max)}...` : cleaned;
}
