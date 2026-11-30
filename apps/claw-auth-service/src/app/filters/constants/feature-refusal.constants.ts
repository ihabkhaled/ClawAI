import { FeatureAccessErrorCode } from '@claw/shared-types';
import { THREAD_ALLOWANCE_UNAVAILABLE_CODE } from '../../../modules/credit/constants/thread-job-budget.constants';

/** Only a refusal with one of these codes may add its feature and allowance fields to the body. */
export const FEATURE_REFUSAL_CODES: ReadonlySet<string> = new Set<string>([
  THREAD_ALLOWANCE_UNAVAILABLE_CODE,
  ...Object.values(FeatureAccessErrorCode),
]);
