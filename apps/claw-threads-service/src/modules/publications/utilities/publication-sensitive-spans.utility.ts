import { createHash } from 'node:crypto';

import { findPrivateKeySpans } from '@claw/shared-utilities';

import {
  PUBLICATION_CARD_CANDIDATE_PATTERN,
  PUBLICATION_CARD_NETWORK_PATTERNS,
  PUBLICATION_CONSENTABLE_KINDS,
  PUBLICATION_EMAIL_MASK,
  PUBLICATION_EMAIL_PATTERN,
  PUBLICATION_EVIDENCE_MARKER_PATTERN,
  PUBLICATION_MASK,
  PUBLICATION_MASK_VISIBLE_CHARS,
  PUBLICATION_SECRET_PATTERNS,
  PUBLICATION_SSN_PATTERN,
} from '../constants/publication-safety.constants';
import { foldDigits } from './digit-folding.utility';
import { blankRanges, findIbanRanges } from './publication-iban.utility';
import { passesLuhn } from './publication-luhn.utility';
import type {
  PublicationSafetyFindingKind,
  PublicationSensitiveSpan,
  SensitiveHit,
} from '../types/publication-safety.types';

export function isConsentableKind(kind: PublicationSafetyFindingKind): boolean {
  return PUBLICATION_CONSENTABLE_KINDS.includes(kind);
}

/** The same value however it is spaced, dashed, cased or which digits it is written in. */
export function hashSensitiveValue(value: string): string {
  const normalized = foldDigits(value).replaceAll(/[\s-]/gu, '').toLowerCase();
  return createHash('sha256').update(normalized).digest('hex');
}

/** A number with a payment network's prefix and length; any other checksum number is an account. */
export function cardKindOf(value: string): 'CARD' | 'ACCOUNT' {
  const digits = foldDigits(value).replaceAll(/\D/gu, '');
  return PUBLICATION_CARD_NETWORK_PATTERNS.some((pattern) => pattern.test(digits))
    ? 'CARD'
    : 'ACCOUNT';
}

function blank(match: string): string {
  return ' '.repeat(match.length);
}

/** Link targets, URLs and evidence ids blanked, same length, so positions still line up. */
function numberSearchText(folded: string): string {
  return folded
    .replaceAll(/\]\([^)\s]{1,2048}\)/gu, (match) => `]${blank(match.slice(1))}`)
    .replaceAll(/(?:https?|ftp):\/\/[^\s<>)\]]{1,2048}/giu, blank)
    .replaceAll(/\bwww\.[^\s<>)\]]{1,2048}/giu, blank)
    .replaceAll(PUBLICATION_EVIDENCE_MARKER_PATTERN, blank);
}

/** Every match of a pattern without the `g` flag (exec then starts at 0 each time). */
function allMatches(pattern: RegExp, text: string): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  let offset = 0;
  while (offset < text.length) {
    const match = pattern.exec(text.slice(offset));
    if (!match || match[0] === '') break;
    const start = offset + match.index;
    found.push([start, start + match[0].length]);
    offset = start + match[0].length;
  }
  return found;
}

function cardMatches(text: string): Array<[number, number]> {
  return [...text.matchAll(PUBLICATION_CARD_CANDIDATE_PATTERN)].flatMap((match) =>
    passesLuhn(match[0].replaceAll(/\D/gu, ''))
      ? [[match.index, match.index + match[0].length] as [number, number]]
      : [],
  );
}

/**
 * In order and without overlaps. A hit inside an earlier one is dropped, except that a secret is
 * never cut by a value that starts before it: the two become one secret span covering both.
 */
function mergeHits(hits: readonly SensitiveHit[]): SensitiveHit[] {
  const merged: SensitiveHit[] = [];
  for (const { kind, range } of hits) {
    const [start, end] = range;
    const previous = merged.at(-1);
    if (!previous || start >= previous.range[1]) {
      merged.push({ kind, range });
    } else if (kind === 'SECRET' || previous.kind === 'SECRET') {
      previous.kind = 'SECRET';
      previous.range = [previous.range[0], Math.max(previous.range[1], end)];
    }
  }
  return merged;
}

/**
 * Where each flagged value sits in the article itself, in order and without overlaps. A private
 * key is one span from its BEGIN line to its END line (or the end of its material). A grouped
 * IBAN is one span, separators included, and its digit groups are not read as a card or an id.
 */
export function findSensitiveSpans(markdown: string): PublicationSensitiveSpan[] {
  const whole = foldDigits(markdown);
  const prose = numberSearchText(whole);
  const ibans = findIbanRanges(prose);
  const numbers = blankRanges(prose, ibans);
  const hits: SensitiveHit[] = [
    ...findPrivateKeySpans(whole).map(({ start, end }) => ({
      kind: 'SECRET' as const,
      range: [start, end] as [number, number],
    })),
    ...PUBLICATION_SECRET_PATTERNS.flatMap((pattern) =>
      allMatches(pattern, whole).map((range) => ({ kind: 'SECRET' as const, range })),
    ),
    ...allMatches(PUBLICATION_EMAIL_PATTERN, whole).map((range) => ({
      kind: 'EMAIL' as const,
      range,
    })),
    ...ibans.map((range) => ({ kind: 'IBAN' as const, range })),
    ...allMatches(PUBLICATION_SSN_PATTERN, numbers).map((range) => ({
      kind: 'SSN' as const,
      range,
    })),
    ...cardMatches(numbers).map((range) => ({
      kind: cardKindOf(numbers.slice(range[0], range[1])),
      range,
    })),
  ].sort((a, b) => a.range[0] - b.range[0] || b.range[1] - a.range[1]);
  return mergeHits(hits).map(({ kind, range: [start, end] }) => ({
    kind,
    start,
    end,
    value: markdown.slice(start, end),
    consentable: isConsentableKind(kind),
  }));
}

/** What replaces a hidden value: nothing of a secret or address, the last four of a number. */
function maskOf(span: PublicationSensitiveSpan): string {
  if (span.kind === 'EMAIL') return PUBLICATION_EMAIL_MASK;
  if (span.kind === 'SECRET') return PUBLICATION_MASK;
  const compact = foldDigits(span.value).replaceAll(/[\s-]/gu, '');
  const prefix = span.kind === 'IBAN' ? compact.slice(0, 2) : '';
  return `${prefix}${PUBLICATION_MASK}${compact.slice(-PUBLICATION_MASK_VISIBLE_CHARS)}`;
}

/** The article with only these values hidden; every other character is unchanged. */
export function redactSensitive(
  markdown: string,
  spans: readonly PublicationSensitiveSpan[],
): string {
  return [...spans]
    .sort((a, b) => b.start - a.start)
    .reduce(
      (text, span) => `${text.slice(0, span.start)}${maskOf(span)}${text.slice(span.end)}`,
      markdown,
    );
}

/** The article without the values its author consented to publish (secrets and cards never count). */
export function withoutConsentedValues(markdown: string, consented: ReadonlySet<string>): string {
  return consented.size === 0
    ? markdown
    : findSensitiveSpans(markdown)
        .filter((span) => span.consentable && consented.has(hashSensitiveValue(span.value)))
        .sort((a, b) => b.start - a.start)
        .reduce(
          (text, span) => `${text.slice(0, span.start)}${blank(span.value)}${text.slice(span.end)}`,
          markdown,
        );
}
