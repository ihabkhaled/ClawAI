import { HighlightErrorCode } from '@claw/shared-types';

import { PlatformModelChoiceProblem } from '../../../model-choice/enums/platform-model-choice-problem.enum';

/** Each refusal of a platform model chain as the code the admin screen translates. */
export const HIGHLIGHT_POLICY_MODEL_ERROR_CODES: Readonly<
  Record<PlatformModelChoiceProblem, HighlightErrorCode>
> = {
  [PlatformModelChoiceProblem.STYLE_MISMATCH]:
    HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_STYLE_MISMATCH,
  [PlatformModelChoiceProblem.UNKNOWN_MODEL]: HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_UNKNOWN,
  [PlatformModelChoiceProblem.NOT_VISION]: HighlightErrorCode.HIGHLIGHT_POLICY_MODEL_NOT_VISION,
  [PlatformModelChoiceProblem.CATALOG_UNAVAILABLE]:
    HighlightErrorCode.HIGHLIGHT_POLICY_CATALOG_UNAVAILABLE,
};
