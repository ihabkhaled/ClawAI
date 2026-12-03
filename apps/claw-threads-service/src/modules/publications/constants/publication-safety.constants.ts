/**
 * Matched against the whole text, URLs included: a secret or an address is dangerous wherever it sits.
 * Private keys are not here: `findPrivateKeySpans` (`@claw/shared-utilities`) takes the whole block.
 * A pattern for the BEGIN line alone made "hide" publish the key body (2026-12-03).
 */
export const PUBLICATION_SECRET_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/u,
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,120}\b/u,
  /\bAIza[0-9A-Za-z_-]{35}\b/u,
  /\bxox[baprs]-[0-9A-Za-z-]{10,120}\b/u,
  /\b[rs]k_(?:live|test)_[0-9A-Za-z]{20,64}\b/u,
  /\beyJ[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,2000}\b/u,
  /\b(?:postgres|postgresql|mysql|mongodb|redis|amqp)(?:\+srv)?:\/\/[^\s:@/]{1,128}:[^\s:@/]{1,128}@/iu,
  /\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[=:]\s*["']?[A-Za-z0-9_\-./+]{16,128}/iu,
];

export const PUBLICATION_EMAIL_PATTERN =
  /\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,24}\b/u;

/**
 * Numeric identifiers are only judged in PROSE (URLs, link targets and evidence markers removed):
 * a 16-digit id inside a citation URL is not a card. Candidates are digit runs with word edges and
 * must then pass the Luhn checksum.
 */
export const PUBLICATION_CARD_CANDIDATE_PATTERN =
  /(?<![\p{L}\p{N}_])\d[\d -]{11,21}\d(?![\p{L}\p{N}_])/gu;
export const PUBLICATION_SSN_PATTERN = /(?<![\p{L}\p{N}_])\d{3}-\d{2}-\d{4}(?![\p{L}\p{N}_])/u;
/**
 * An unbroken IBAN shape. Grouped IBANs (`DE89 3704 0044 0532 0130 00`) are found by
 * `findIbanRanges`, which also checks their country length and mod-97 checksum (ADR-236 addendum).
 */
export const PUBLICATION_IBAN_PATTERN = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/gu;

/**
 * Payment card networks by prefix and length. A checksum number matching none of these is treated
 * as an account number, which its author may consent to publish; a card never.
 */
export const PUBLICATION_CARD_NETWORK_PATTERNS: readonly RegExp[] = [
  /^4(?:\d{12}|\d{15}|\d{18})$/u,
  /^5[1-5]\d{14}$/u,
  /^2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12}$/u,
  /^3[47]\d{13}$/u,
  /^6(?:011\d{12}|5\d{14}|4[4-9]\d{13})\d{0,3}$/u,
  /^3(?:0[0-5]|[68]\d)\d{11}\d{0,5}$/u,
  /^35(?:2[89]|[3-8]\d)\d{12}\d{0,3}$/u,
  /^62\d{14}\d{0,3}$/u,
  /^(?:50|5[6-9]|6[37])\d{10}\d{0,7}$/u,
];
/** What an author may consent to publish. Secrets, card numbers and national ids never. */
export const PUBLICATION_CONSENTABLE_KINDS: readonly string[] = ['IBAN', 'ACCOUNT', 'EMAIL'];
/** A bracketed evidence id (or a list of them): its digits are never a personal number. */
export const PUBLICATION_EVIDENCE_MARKER_PATTERN = /\[{1,2}[0-9a-f]{16}[0-9a-f,\s[\]]{0,600}\]/giu;
export const PUBLICATION_MASK = '\u2022\u2022\u2022\u2022';
export const PUBLICATION_EMAIL_MASK = '\u2022\u2022\u2022@\u2022\u2022\u2022';
export const PUBLICATION_MASK_VISIBLE_CHARS = 4;

/** Characters of context shown on each side of a flagged passage. */
export const PUBLICATION_FINDING_CONTEXT_CHARS = 28;
export const PUBLICATION_MAX_FINDINGS = 5;

/** Reasons in the order they are reported. */
export const PUBLICATION_REASON_ORDER = ['POSSIBLE_SECRET', 'POSSIBLE_PII'] as const;
