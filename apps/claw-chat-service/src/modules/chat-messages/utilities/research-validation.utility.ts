/**
 * The claim statuses research-service computed (ADR-243), read leniently (an older research-service sends none) and
 * printed inside an untrusted fence: claim text comes from web pages.
 */
import {
  RESEARCH_CLAIM_CONTRADICTS,
  RESEARCH_CLAIM_STATUSES,
  RESEARCH_CLAIM_SUPPORTS,
  RESEARCH_VALIDATION_ANGLE_PATTERN,
  RESEARCH_VALIDATION_LEAD,
  RESEARCH_VALIDATION_MAX_CLAIMS,
  RESEARCH_VALIDATION_MAX_EXPLANATION_CHARS,
  RESEARCH_VALIDATION_MAX_TEXT_CHARS,
  RESEARCH_VALIDATION_TAG,
} from '../constants/research-validation.constants';
import type {
  ResearchBundleValidation,
  ResearchClaimView,
} from '../types/research-validation.types';
import { fenceUntrusted, sanitizeUntrustedText } from './untrusted-fence.utility';

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function rawClaimsOf(bundle: unknown): unknown[] {
  return listOf(recordOf(recordOf(bundle)['validation'])['claims']);
}

/** One line of plain data: no hostile code points, no line breaks, nothing that can read as a tag. */
function dataLine(text: string, maxChars: number): string {
  return sanitizeUntrustedText(text)
    .replaceAll(RESEARCH_VALIDATION_ANGLE_PATTERN, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, maxChars);
}

function claimOf(raw: unknown): ResearchClaimView[] {
  const claim = recordOf(raw);
  const status = textOf(claim['status']);
  const text = textOf(claim['text']);
  if (!RESEARCH_CLAIM_STATUSES.has(status) || text.length === 0) {
    return [];
  }
  const edges = listOf(claim['evidence']).map(recordOf);
  const idsFor = (relation: string): string[] =>
    edges.filter((edge) => edge['relation'] === relation).map((edge) => textOf(edge['itemId']));
  return [
    {
      id: textOf(claim['id']),
      status,
      text: dataLine(text, RESEARCH_VALIDATION_MAX_TEXT_CHARS),
      explanation: dataLine(
        textOf(claim['explanation']),
        RESEARCH_VALIDATION_MAX_EXPLANATION_CHARS,
      ),
      supportingIds: idsFor(RESEARCH_CLAIM_SUPPORTS),
      contradictingIds: idsFor(RESEARCH_CLAIM_CONTRADICTS),
    },
  ];
}

/** The claims of a research bundle; none when it carries no validation or one of another shape. */
export function researchClaimsOf(bundle: unknown): ResearchClaimView[] {
  return rawClaimsOf(bundle).flatMap(claimOf).slice(0, RESEARCH_VALIDATION_MAX_CLAIMS);
}

/** The validation of two research rounds merged: their claims together, or nothing. */
export function mergeResearchValidation(
  first: unknown,
  second: unknown,
): ResearchBundleValidation | undefined {
  // Parsed JSON from the wire, so every element is a JSON value.
  const claims = [
    ...rawClaimsOf(first),
    ...rawClaimsOf(second),
  ] as ResearchBundleValidation['claims'];
  return claims.length === 0 ? undefined : { claims };
}

/** `[n]` numbers of the cited sources that are in this prompt, in prompt order. */
function numbersOf(ids: readonly string[], evidence: ReadonlyArray<{ id: string }>): string {
  return evidence
    .flatMap((item, index) => (ids.includes(item.id) ? [`[${String(index + 1)}]`] : []))
    .join(', ');
}

function claimLine(claim: ResearchClaimView, evidence: ReadonlyArray<{ id: string }>): string {
  const supporting = numbersOf(claim.supportingIds, evidence);
  const contradicting = numbersOf(claim.contradictingIds, evidence);
  const sources = [
    ...(supporting.length > 0 ? [`supported by ${supporting}`] : []),
    ...(contradicting.length > 0 ? [`disagreed by ${contradicting}`] : []),
  ].join('; ');
  return [
    `- ${claim.status}: "${claim.text}"`,
    ...(sources.length > 0 ? [`(${sources})`] : []),
    claim.explanation,
  ]
    .join(' ')
    .trim();
}

/** The evidence-check block of a prompt, or null when there is nothing to show. */
export function formatResearchValidationBlock(
  claims: readonly ResearchClaimView[] | undefined,
  evidence: ReadonlyArray<{ id: string }>,
): string | null {
  if (claims === undefined || claims.length === 0) {
    return null;
  }
  const body = claims.map((claim) => claimLine(claim, evidence)).join('\n');
  return `${RESEARCH_VALIDATION_LEAD}\n${fenceUntrusted({ tag: RESEARCH_VALIDATION_TAG, attributes: [], body })}`;
}
