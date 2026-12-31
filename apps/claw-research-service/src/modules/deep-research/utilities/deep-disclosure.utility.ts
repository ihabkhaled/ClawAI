import { createHmac } from 'node:crypto';

import {
  DEEP_DISCLOSURE_HASH_LABEL,
  DEEP_DISCLOSURE_PATTERNS,
  DEEP_DISCLOSURE_RECIPIENTS,
  DEEP_DISCLOSURE_REMOVED,
  DEEP_DISCLOSURE_VERSION,
} from '../constants/deep-disclosure.constants';

import type { DeepDisclosureFinding, DeepDisclosureInput } from '../types/deep-disclosure.types';

const maskOf = (value: string): string => `${value.slice(0, 2)}…`;

/** Every text of one input, in a fixed order. */
export const disclosureTextsOf = (input: DeepDisclosureInput): string[] => [
  input.topic,
  ...input.questions,
  input.focus ?? '',
];

/** One finding per category and masked value. */
export function findDisclosures(texts: string[]): DeepDisclosureFinding[] {
  const found = new Map<string, DeepDisclosureFinding>();
  for (const text of texts) {
    for (const { category, pattern } of DEEP_DISCLOSURE_PATTERNS) {
      for (const [value] of text.matchAll(pattern)) {
        const excerpt = maskOf(value);
        found.set(`${category}:${excerpt}`, { category, excerpt });
      }
    }
  }
  return [...found.values()];
}

export function redactDisclosures(text: string): string {
  return DEEP_DISCLOSURE_PATTERNS.reduce(
    (out, { pattern }) => out.replace(pattern, DEEP_DISCLOSURE_REMOVED),
    text,
  );
}

export const redactedInputOf = (input: DeepDisclosureInput): DeepDisclosureInput => ({
  topic: redactDisclosures(input.topic),
  questions: input.questions.map(redactDisclosures),
  focus: input.focus === null ? null : redactDisclosures(input.focus),
});

/**
 * A keyed hash of the exact text, the wording version and the recipients: a changed one is a new revision. Keyed
 * from `ENCRYPTION_KEY` under its own label, so a stored hash cannot be used to guess the text.
 */
export function disclosureRevisionOf(input: DeepDisclosureInput): string {
  const hex = process.env['ENCRYPTION_KEY'];
  if (hex?.length !== 64) {
    throw new Error('ENCRYPTION_KEY must be a 64-character hex string');
  }
  const key = createHmac('sha256', Buffer.from(hex, 'hex'))
    .update(DEEP_DISCLOSURE_HASH_LABEL)
    .digest();
  return createHmac('sha256', key)
    .update(
      JSON.stringify([
        DEEP_DISCLOSURE_VERSION,
        DEEP_DISCLOSURE_RECIPIENTS,
        disclosureTextsOf(input),
      ]),
    )
    .digest('hex');
}
