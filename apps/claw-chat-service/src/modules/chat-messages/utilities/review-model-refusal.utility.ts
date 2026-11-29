import { BusinessException } from '../../../common/errors';
import { REVIEW_MODEL_REFUSAL_CODES } from '../constants/judge-referee.constants';

/** True when a judge or critic did not run because its model is not the user's to use. */
export function isReviewModelRefusal(error: unknown): boolean {
  return error instanceof BusinessException && REVIEW_MODEL_REFUSAL_CODES.has(error.code);
}
