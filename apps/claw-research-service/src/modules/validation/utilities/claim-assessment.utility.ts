import { sha1Short } from '../../../common/utilities/hash.utility';
import {
  CLAIM_CORROBORATED_STATUSES,
  CLAIM_MAX_ASSESSED,
  CLAIM_MAX_EDGES,
  CLAIM_STRONG_INDEPENDENT,
  CLAIM_VERIFIED_INDEPENDENT,
} from '../constants/claim.constants';
import { CredibilityLevel } from '../enums/credibility-level.enum';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import { EvidenceStatus } from '../enums/evidence-status.enum';
import { claimExplanationOf } from './claim-explanation.utility';
import { relationOf, sharesFigure } from './claim-compare.utility';
import { quoteAppearsIn } from './quote-match.utility';
import type {
  AssessedClaim,
  ClaimContext,
  ClaimEvidenceEdge,
  ClaimMatch,
  ClaimSentence,
  ClaimStanding,
  SourceAssessment,
} from '../types/validation.types';

/**
 * Claims, most credible source first. A sentence already used as evidence for a
 * claim never starts a claim of its own, so one point is assessed once.
 */
export function assessClaims(
  candidates: readonly ClaimSentence[],
  context: ClaimContext,
): Array<{ claim: AssessedClaim; origin: ClaimSentence; matches: ClaimMatch[] }> {
  const used = new Set<ClaimSentence>();
  const assessed: Array<{ claim: AssessedClaim; origin: ClaimSentence; matches: ClaimMatch[] }> =
    [];
  for (const origin of candidates) {
    // A sentence that supports a listed claim is that claim again, not a new one.
    const repeats = assessed.some(
      (entry) => relationOf(entry.origin, origin) === EvidenceRelation.SUPPORTS,
    );
    if (used.has(origin) || repeats || assessed.length >= CLAIM_MAX_ASSESSED) {
      continue;
    }
    const matches = matchesOf(origin, context);
    used.add(origin);
    for (const match of matches) {
      used.add(match.sentence);
    }
    assessed.push({ claim: toClaim(origin, matches, context), origin, matches });
  }
  return assessed;
}

/**
 * One match per OTHER cluster: a sentence that supports the claim wins over one
 * that disputes it (a source reporting the same figure supports it, whatever else
 * it reports). The origin's own cluster is the same text and counts nothing.
 */
function matchesOf(origin: ClaimSentence, context: ClaimContext): ClaimMatch[] {
  const byCluster = new Map<string, ClaimMatch>();
  for (const sentence of context.sentences) {
    if (sentence.clusterId === origin.clusterId) {
      continue;
    }
    const current = byCluster.get(sentence.clusterId);
    if (current?.relation === EvidenceRelation.SUPPORTS) {
      continue;
    }
    const relation = relationOf(origin, sentence);
    if (relation === EvidenceRelation.SUPPORTS || (relation !== null && current === undefined)) {
      byCluster.set(sentence.clusterId, { sentence, relation });
    }
  }
  return [...byCluster.values()];
}

function toClaim(
  origin: ClaimSentence,
  matches: readonly ClaimMatch[],
  context: ClaimContext,
): AssessedClaim {
  const standing = standingOf(origin, matches, context);
  // Denial wording anywhere on this topic about the SAME figure counts, not only in matched sentences.
  const refutationWording = context.refutations.some((sentence) => sharesFigure(origin, sentence));
  const status = refutationWording ? cappedStatus(statusOf(standing)) : statusOf(standing);
  const params = {
    refutationWording,
    independentSupport: standing.support,
    independentContradict: standing.contradict,
    copiesNotCounted: (context.clusterSizes.get(origin.clusterId) ?? 1) - 1,
    hasHighCredibility: standing.supportHasHigh,
  };
  return {
    id: sha1Short(`claim:${origin.itemId}:${origin.text}`),
    text: origin.text,
    status,
    explanation: claimExplanationOf(status, params),
    params,
    evidence: [{ sentence: origin, relation: EvidenceRelation.SUPPORTS }, ...matches]
      .slice(0, CLAIM_MAX_EDGES)
      .map((match) => toEdge(match, context)),
  };
}

function toEdge({ sentence, relation }: ClaimMatch, context: ClaimContext): ClaimEvidenceEdge {
  return {
    itemId: sentence.itemId,
    relation,
    quote: sentence.text,
    quoteVerified: quoteAppearsIn(sentence.text, context.textByItem.get(sentence.itemId) ?? ''),
    ...(sentence.timestampSec === undefined ? {} : { timestampSec: sentence.timestampSec }),
  };
}

function standingOf(
  origin: ClaimSentence,
  matches: readonly ClaimMatch[],
  context: ClaimContext,
): ClaimStanding {
  const assessmentOf = (sentence: ClaimSentence): SourceAssessment | undefined =>
    context.assessments.get(sentence.itemId);
  const side = (relation: EvidenceRelation): ClaimSentence[] =>
    matches.filter((match) => match.relation === relation).map((match) => match.sentence);
  const supporting = [origin, ...side(EvidenceRelation.SUPPORTS)];
  const contradicting = side(EvidenceRelation.CONTRADICTS);
  const best = (sentences: readonly ClaimSentence[]): number =>
    Math.max(0, ...sentences.map((sentence) => assessmentOf(sentence)?.score ?? 0));
  const originAssessment = assessmentOf(origin);
  return {
    support: supporting.length,
    contradict: contradicting.length,
    supportHasHigh: supporting.some(
      (sentence) => assessmentOf(sentence)?.level === CredibilityLevel.HIGH,
    ),
    strongestSupport: best(supporting),
    strongestContradict: best(contradicting),
    originWeak:
      originAssessment === undefined ||
      originAssessment.level === CredibilityLevel.LOW ||
      context.snippetOnly.has(origin.itemId),
  };
}

/** A repeated figure never verifies a statement some of its sentences deny. */
function cappedStatus(status: EvidenceStatus): EvidenceStatus {
  return CLAIM_CORROBORATED_STATUSES.has(status) ? EvidenceStatus.UNVERIFIED : status;
}

/** The plan's seven statuses, from independent counts only (copies never add). */
export function statusOf(standing: ClaimStanding): EvidenceStatus {
  if (standing.contradict > 0) {
    return standing.contradict > standing.support &&
      standing.strongestContradict >= standing.strongestSupport
      ? EvidenceStatus.CONTRADICTED
      : EvidenceStatus.DISPUTED;
  }
  if (standing.support >= CLAIM_VERIFIED_INDEPENDENT && standing.supportHasHigh) {
    return EvidenceStatus.VERIFIED;
  }
  if (
    standing.support >= CLAIM_STRONG_INDEPENDENT ||
    (standing.support >= 2 && standing.supportHasHigh)
  ) {
    return EvidenceStatus.STRONGLY_SUPPORTED;
  }
  if (standing.support >= 2) {
    return EvidenceStatus.PARTIALLY_SUPPORTED;
  }
  return standing.originWeak ? EvidenceStatus.INSUFFICIENT_EVIDENCE : EvidenceStatus.UNVERIFIED;
}
