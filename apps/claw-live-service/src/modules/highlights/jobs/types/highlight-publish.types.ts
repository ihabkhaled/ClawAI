import type { HighlightPublishSettings, HighlightYoutubeAvailability } from '@claw/shared-types';

import type { HighlightYoutubeAccountStatus, LivePlatform } from '../../../../generated/prisma';

export type HighlightAutoUploadCheck = {
  publish: HighlightPublishSettings;
  rightsAccepted: boolean;
  uploadsEnabled: boolean;
  platform: LivePlatform;
  availability: HighlightYoutubeAvailability;
  /** The caller's own account, or null when it is not theirs, revoked or not given. */
  accountStatus: HighlightYoutubeAccountStatus | null;
};

export type HighlightPublishCheckRequest = {
  userId: string;
  publish: HighlightPublishSettings;
  rightsAccepted: boolean;
  uploadsEnabled: boolean;
  platform: LivePlatform;
};
