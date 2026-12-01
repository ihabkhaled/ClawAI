import { LiveHistoryErrorCode } from '../../../common/enums/live-history-error-code.enum';
import { PlatformModelChoiceProblem } from '../../model-choice/enums/platform-model-choice-problem.enum';

/** Each refusal of a platform model chain as the code the admin screen translates. */
export const LIVE_POLICY_MODEL_ERROR_CODES: Readonly<
  Record<PlatformModelChoiceProblem, LiveHistoryErrorCode>
> = {
  [PlatformModelChoiceProblem.STYLE_MISMATCH]: LiveHistoryErrorCode.POLICY_MODEL_STYLE_MISMATCH,
  [PlatformModelChoiceProblem.UNKNOWN_MODEL]: LiveHistoryErrorCode.POLICY_MODEL_UNKNOWN,
  [PlatformModelChoiceProblem.NOT_VISION]: LiveHistoryErrorCode.POLICY_MODEL_NOT_VISION,
  [PlatformModelChoiceProblem.CATALOG_UNAVAILABLE]: LiveHistoryErrorCode.POLICY_CATALOG_UNAVAILABLE,
};
