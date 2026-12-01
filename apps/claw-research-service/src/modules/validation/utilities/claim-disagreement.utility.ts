import {
  VALIDATION_MAX_FIGURES_PER_SIDE,
  VALIDATION_MAX_SIDES,
} from '../constants/notes.constants';
import { EvidenceRelation } from '../enums/evidence-relation.enum';
import { figureLabels, unitsOf } from './claim-compare.utility';
import { sourceHostOf } from './source-score.utility';
import type {
  AssessedClaim,
  ClaimDisagreement,
  ClaimMatch,
  ClaimSentence,
} from '../types/validation.types';

/**
 * The sides of a claim sources disagree on: the claim's own figure first, then each
 * source with another figure of the same unit. Hosts and figures only.
 */
export function disagreementOf(
  claim: AssessedClaim,
  origin: ClaimSentence,
  matches: readonly ClaimMatch[],
  urlByItem: ReadonlyMap<string, string>,
): ClaimDisagreement | null {
  const against = matches.filter((match) => match.relation === EvidenceRelation.CONTRADICTS);
  if (against.length === 0) {
    return null;
  }
  const units = unitsOf(origin);
  const sides = [origin, ...against.map((match) => match.sentence)]
    .map((sentence) => ({
      itemId: sentence.itemId,
      host: sourceHostOf(urlByItem.get(sentence.itemId) ?? ''),
      figures: figureLabels(sentence, units).slice(0, VALIDATION_MAX_FIGURES_PER_SIDE),
    }))
    .filter((side) => side.figures.length > 0);
  return sides.length < 2
    ? null
    : { claimId: claim.id, sides: sides.slice(0, VALIDATION_MAX_SIDES) };
}
