import {
  HighlightErrorCode,
  type HighlightPublishSettings,
  type HighlightRightsInput,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';

import { HighlightYoutubeAccountStatus, type LivePlatform } from '../../../../generated/prisma';
import {
  HIGHLIGHT_RIGHTS_VERSION,
  HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM,
} from '../../contracts/constants/highlight-policy.constants';
import type { HighlightPublishDeclarations } from '../../contracts/types/highlight-job.types';
import { HIGHLIGHT_YOUTUBE_REFUSALS } from '../constants/highlight-publish.constants';
import type { HighlightAutoUploadCheck } from '../types/highlight-publish.types';

/** What the policy and the source say when no publication package is there to ask. */
export function fallbackYoutubeAvailability(
  platform: LivePlatform | null,
): HighlightYoutubeAvailability {
  return platform === HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM
    ? HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE
    : HighlightYoutubeAvailability.NOT_CONFIGURED;
}

/** An attestation of an older text is refused, never recorded. */
export function highlightRightsVersionError(
  rights: HighlightRightsInput | undefined,
): HighlightErrorCode | null {
  if (rights?.accepted !== true) return null;
  return rights.rightsVersion === HIGHLIGHT_RIGHTS_VERSION
    ? null
    : HighlightErrorCode.HIGHLIGHT_RIGHTS_VERSION_STALE;
}

/**
 * Auto-upload needs the rights attestation, all three declarations, an upload path that exists for
 * this source, and the caller's own working channel.
 */
export function highlightAutoUploadError(
  check: HighlightAutoUploadCheck,
): HighlightErrorCode | null {
  if (!check.publish.autoUpload) return null;
  if (!check.rightsAccepted) return HighlightErrorCode.HIGHLIGHT_RIGHTS_REQUIRED;
  const declarations = [
    check.publish.madeForKids,
    check.publish.paidPromotion,
    check.publish.syntheticMedia,
  ];
  if (declarations.some((answer) => typeof answer !== 'boolean')) {
    return HighlightErrorCode.HIGHLIGHT_YOUTUBE_DECLARATIONS_REQUIRED;
  }
  // The YouTube-source and policy switches are checked here too, never only by the publication port.
  // A YouTube link is allowed only when the port offers the upload for the user's own channel (ADR-260).
  if (
    check.platform === HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM &&
    check.availability === HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE
  ) {
    return HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN;
  }
  if (!check.uploadsEnabled) return HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED;
  const unavailable = HIGHLIGHT_YOUTUBE_REFUSALS.get(check.availability);
  if (unavailable !== undefined) return unavailable;
  if (check.accountStatus === null) {
    return HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND;
  }
  return check.accountStatus === HighlightYoutubeAccountStatus.ACTIVE
    ? null
    : HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED;
}

/** What `publish_defaults` stores: the declarations only. Unanswered stays null. */
export function toHighlightDeclarations(
  publish: HighlightPublishSettings,
): HighlightPublishDeclarations {
  return {
    madeForKids: publish.madeForKids ?? null,
    paidPromotion: publish.paidPromotion ?? null,
    syntheticMedia: publish.syntheticMedia ?? null,
    notifySubscribers: publish.notifySubscribers ?? false,
  };
}
