import { findPrivateKeySpans } from '@claw/shared-utilities';

import {
  PUBLICATION_CARD_CANDIDATE_PATTERN,
  PUBLICATION_EMAIL_PATTERN,
  PUBLICATION_FINDING_CONTEXT_CHARS,
  PUBLICATION_MAX_FINDINGS,
  PUBLICATION_REASON_ORDER,
  PUBLICATION_SECRET_PATTERNS,
  PUBLICATION_SSN_PATTERN,
} from '../constants/publication-safety.constants';
import { resolveCitationMarkers } from './citation-marker.utility';
import { foldDigits } from './digit-folding.utility';
import { blankRanges, findIbanRanges } from './publication-iban.utility';
import { passesLuhn } from './publication-luhn.utility';
import {
  cardKindOf,
  isConsentableKind,
  withoutConsentedValues,
} from './publication-sensitive-spans.utility';
import type {
  PublicationSafetyFinding,
  PublicationSafetyReason,
  PublicationSafetyReport,
  PublicationSafetyResult,
} from '../types/publication-safety.types';

function blank(match: string): string {
  return ' '.repeat(match.length);
}

/**
 * The article body without anything that is not prose: markdown link targets, evidence markers
 * such as `[a5505c418699ab68]` (any digit script, any bracket style) and bare URLs. Linear passes
 * only. Markers are removed, not blanked, so a position in the result is not a position in the
 * input; excerpts are cut from the result itself.
 */
export function stripNonProse(markdown: string): string {
  const withoutLinks = markdown.replaceAll(
    /\]\([^)\s]{1,2048}\)/gu,
    (match) => `]${blank(match.slice(1))}`,
  );
  return resolveCitationMarkers(withoutLinks, [])
    .replaceAll(/(?:https?|ftp):\/\/[^\s<>)\]]{1,2048}/giu, blank)
    .replaceAll(/\bwww\.[^\s<>)\]]{1,2048}/giu, blank);
}

function excerptAround(text: string, start: number, end: number, shown: string): string {
  const before = text.slice(Math.max(0, start - PUBLICATION_FINDING_CONTEXT_CHARS), start);
  const after = text.slice(end, end + PUBLICATION_FINDING_CONTEXT_CHARS);
  return `${before}${shown}${after}`.replaceAll(/\s+/gu, ' ').trim();
}

function maskCard(value: string): string {
  const digits = value.replaceAll(/\D/gu, '');
  return `${digits.slice(0, 4)} •••• •••• ${digits.slice(-4)}`;
}

/** Private key blocks blanked, same length: no other finding or excerpt reads inside one. */
function withoutPrivateKeys(text: string): string {
  return blankRanges(
    text,
    findPrivateKeySpans(text).map(({ start, end }): [number, number] => [start, end]),
  );
}

function collectFindings(markdown: string, urls: readonly string[]): PublicationSafetyFinding[] {
  const joined = foldDigits([markdown, ...urls].join('\n'));
  const full = withoutPrivateKeys(joined);
  const prose = withoutPrivateKeys(foldDigits(stripNonProse(markdown)));
  const findings: PublicationSafetyFinding[] = [];
  const add = (kind: PublicationSafetyFinding['kind'], excerpt: string): void => {
    findings.push({
      reason: kind === 'SECRET' ? 'POSSIBLE_SECRET' : 'POSSIBLE_PII',
      kind,
      excerpt,
      consentable: isConsentableKind(kind),
    });
  };

  const key = findPrivateKeySpans(joined).at(0);
  if (key) add('SECRET', excerptAround(full, key.start, key.end, '----…'));
  for (const pattern of PUBLICATION_SECRET_PATTERNS) {
    const match = pattern.exec(full);
    if (match) {
      const shown = `${match[0].slice(0, 4)}…`;
      add('SECRET', excerptAround(full, match.index, match.index + match[0].length, shown));
    }
  }
  const email = PUBLICATION_EMAIL_PATTERN.exec(full);
  if (email) {
    add('EMAIL', excerptAround(full, email.index, email.index + email[0].length, email[0]));
  }
  // A grouped IBAN's digit groups are not also a card or a national id (same rule as the spans).
  const ibans = findIbanRanges(prose);
  const numbers = blankRanges(prose, ibans);
  for (const candidate of numbers.matchAll(PUBLICATION_CARD_CANDIDATE_PATTERN)) {
    if (passesLuhn(candidate[0].replaceAll(/\D/gu, ''))) {
      const end = candidate.index + candidate[0].length;
      add(
        cardKindOf(candidate[0]),
        excerptAround(prose, candidate.index, end, maskCard(candidate[0])),
      );
    }
  }
  const ssn = PUBLICATION_SSN_PATTERN.exec(numbers);
  if (ssn) add('SSN', excerptAround(prose, ssn.index, ssn.index + ssn[0].length, ssn[0]));
  const iban = ibans.at(0);
  if (iban) add('IBAN', excerptAround(prose, iban[0], iban[1], prose.slice(iban[0], iban[1])));
  return findings;
}

function reasonsOf(findings: PublicationSafetyFinding[]): PublicationSafetyReason[] {
  return PUBLICATION_REASON_ORDER.filter((reason) =>
    findings.some((finding) => finding.reason === reason),
  );
}

/**
 * Judges an article. `urls` are the citation targets: they are scanned for secrets and addresses
 * (dangerous anywhere) but never for card, SSN or IBAN shapes, because an id inside a link is not
 * personal data. A card-like number must pass the Luhn checksum.
 */
export function evaluatePublicationSafety(
  markdown: string,
  urls: readonly string[] = [],
  consented: ReadonlySet<string> = new Set(),
): PublicationSafetyResult {
  const reasons = reasonsOf(collectFindings(withoutConsentedValues(markdown, consented), urls));
  return { approved: reasons.length === 0, reasons };
}

/** Same verdict plus the flagged passages (secrets and cards masked) so the owner can remove them. */
export function describePublicationSafety(
  markdown: string,
  urls: readonly string[] = [],
  consented: ReadonlySet<string> = new Set(),
): PublicationSafetyReport {
  const findings = collectFindings(withoutConsentedValues(markdown, consented), urls);
  const reasons = reasonsOf(findings);
  return {
    approved: reasons.length === 0,
    reasons,
    findings: findings.slice(0, PUBLICATION_MAX_FINDINGS),
  };
}
