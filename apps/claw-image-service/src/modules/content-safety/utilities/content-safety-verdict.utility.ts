import { PERCENT } from '../constants/content-safety.constants';
import { ContentSafetyCategory, ContentSafetyVerdictKind } from '../enums/content-safety.enums';
import type { ContentJudgeAnswer, ContentSafetyVerdict } from '../types/content-safety.types';

/**
 * The verdict for an answered judge call. A child comes first: it is the graver of the two. The cut-off is the
 * admin setting, so a "yes" of at least that many percent refuses.
 */
export function verdictOf(
  answer: ContentJudgeAnswer,
  refuseAtPercent: number,
): ContentSafetyVerdict {
  if (!answer.answered) {
    return { kind: ContentSafetyVerdictKind.NO_ANSWER, reason: answer.reason };
  }
  if (answer.minor * PERCENT >= refuseAtPercent) {
    return { kind: ContentSafetyVerdictKind.REFUSED, category: ContentSafetyCategory.MINOR };
  }
  if (answer.realPersonSexual * PERCENT >= refuseAtPercent) {
    return {
      kind: ContentSafetyVerdictKind.REFUSED,
      category: ContentSafetyCategory.REAL_PERSON_SEXUAL,
    };
  }
  return { kind: ContentSafetyVerdictKind.ALLOWED };
}
