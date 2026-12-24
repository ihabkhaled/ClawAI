import { HighlightRenditionAspect, HighlightVisibility } from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_ADMIN_CLIENT_ID_PATTERN,
  HIGHLIGHT_CLIENT_SECRET_MAX_CHARS,
  HIGHLIGHT_CONSENT_VERSION_MAX_CHARS,
  HIGHLIGHT_OAUTH_CODE_MAX_CHARS,
  HIGHLIGHT_OAUTH_STATE_PATTERN,
  HIGHLIGHT_PAGE_TOKEN_PATTERN,
  HIGHLIGHT_PRINTABLE_TOKEN_PATTERN,
  HIGHLIGHT_REDIRECT_URI_MAX_CHARS,
} from '../constants/highlight-youtube.constants';
import { HIGHLIGHT_PUBLISH_CLIP_IDS_MAX } from '../constants/highlight-youtube-upload.constants';

export const highlightPathIdSchema = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);

export const highlightOauthStartBodySchema = z.strictObject({
  consentVersion: z.string().min(1).max(HIGHLIGHT_CONSENT_VERSION_MAX_CHARS),
});

export const highlightOauthCompleteBodySchema = z.strictObject({
  code: z.string().max(HIGHLIGHT_OAUTH_CODE_MAX_CHARS).regex(HIGHLIGHT_PRINTABLE_TOKEN_PATTERN),
  state: z.string().regex(HIGHLIGHT_OAUTH_STATE_PATTERN),
});

const declaration = z.boolean().nullable().optional();

const instant = z.iso.datetime({ offset: true });

/** The shape only; the time rules are the policy's and have their own error codes (ADR-313). */
export const highlightScheduleSchema = z.strictObject({
  startAt: instant,
  gapMinutes: z.number().int().min(1),
  times: z
    .array(z.strictObject({ clipId: highlightPathIdSchema, publishAt: instant }))
    .max(HIGHLIGHT_PUBLISH_CLIP_IDS_MAX)
    .refine(
      (times) => new Set(times.map((time) => time.clipId)).size === times.length,
      'a clip is listed twice',
    )
    .optional(),
});

/** The declarations are optional here so a missing one gets its own error code. */
const publicationShape = {
  accountId: highlightPathIdSchema,
  aspect: z.enum(HighlightRenditionAspect),
  visibility: z.enum(HighlightVisibility),
  madeForKids: declaration,
  paidPromotion: declaration,
  syntheticMedia: declaration,
  notifySubscribers: z.boolean().optional(),
  schedule: highlightScheduleSchema.optional(),
};

export const highlightPublicationBodySchema = z.strictObject(publicationShape);

export const highlightJobPublicationBodySchema = z.strictObject({
  ...publicationShape,
  clipIds: z.array(highlightPathIdSchema).min(1).max(HIGHLIGHT_PUBLISH_CLIP_IDS_MAX).optional(),
});

export const highlightRetryBodySchema = z.strictObject({
  acceptDuplicateRisk: z.boolean().optional(),
});

export const highlightVisibilityBodySchema = z.strictObject({
  visibility: z.enum(HighlightVisibility),
});

export const highlightYoutubeAppBodySchema = z.strictObject({
  clientId: z.string().regex(HIGHLIGHT_ADMIN_CLIENT_ID_PATTERN),
  clientSecret: z
    .string()
    .max(HIGHLIGHT_CLIENT_SECRET_MAX_CHARS)
    .regex(HIGHLIGHT_PRINTABLE_TOKEN_PATTERN)
    .optional(),
  // Optional: the server has one address. A different one is refused.
  redirectUri: z.string().min(1).max(HIGHLIGHT_REDIRECT_URI_MAX_CHARS).optional(),
  enabled: z.boolean(),
});

/** `GET /highlights/youtube/videos` and `/live-streams`: both optional; the cursor is Google's own page token. */
export const highlightOwnVideosQuerySchema = z.strictObject({
  accountId: highlightPathIdSchema.optional(),
  cursor: z.string().regex(HIGHLIGHT_PAGE_TOKEN_PATTERN).optional(),
});
