import { HighlightTiktokPrivacy } from '@claw/shared-types';
import type { HighlightTiktokCreatorInfoResponse } from '@claw/shared-types';

export function tiktokCreator(
  overrides: Partial<HighlightTiktokCreatorInfoResponse> = {},
): HighlightTiktokCreatorInfoResponse {
  return {
    nickname: 'Clip Maker',
    username: 'clipmaker',
    avatarUrl: null,
    privacyOptions: [
      HighlightTiktokPrivacy.PUBLIC_TO_EVERYONE,
      HighlightTiktokPrivacy.MUTUAL_FOLLOW_FRIENDS,
      HighlightTiktokPrivacy.SELF_ONLY,
    ],
    commentDisabled: false,
    duetDisabled: true,
    stitchDisabled: false,
    maxVideoDurationSeconds: 600,
    onlyPrivateAllowed: false,
    limits: {
      defaultGapMinutes: 30,
      maxGapMinutes: 60,
      maxHoldHours: 72,
      dailyPostLimit: 15,
      postsInLast24Hours: 0,
      latestPendingAt: null,
      maxTitleChars: 2200,
    },
    ...overrides,
  };
}
