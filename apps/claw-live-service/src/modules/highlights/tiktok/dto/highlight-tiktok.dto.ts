import {
  HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS,
  HighlightRenditionAspect,
  HighlightTiktokPrivacy,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  HIGHLIGHT_ADMIN_CLIENT_ID_PATTERN,
  HIGHLIGHT_CLIENT_SECRET_MAX_CHARS,
  HIGHLIGHT_CONSENT_VERSION_MAX_CHARS,
  HIGHLIGHT_OAUTH_CODE_MAX_CHARS,
  HIGHLIGHT_OAUTH_STATE_PATTERN,
  HIGHLIGHT_PRINTABLE_TOKEN_PATTERN,
} from '../../youtube/constants/highlight-youtube.constants';
import {
  highlightPathIdSchema,
  highlightScheduleSchema,
} from '../../youtube/dto/highlight-youtube.dto';
import { HIGHLIGHT_TIKTOK_CLIPS_PER_REQUEST_MAX } from '../constants/highlight-tiktok.constants';

/** No field has a default: the user chooses privacy and every switch (TikTok's audit rules). */
export const highlightTiktokPostsBodySchema = z.strictObject({
  accountId: highlightPathIdSchema,
  aspect: z.enum(HighlightRenditionAspect),
  clips: z
    .array(
      z.strictObject({
        clipId: highlightPathIdSchema,
        title: z.string().max(HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS),
      }),
    )
    .min(1)
    .max(HIGHLIGHT_TIKTOK_CLIPS_PER_REQUEST_MAX)
    .refine(
      (clips) => new Set(clips.map((clip) => clip.clipId)).size === clips.length,
      'a clip is listed twice',
    ),
  schedule: highlightScheduleSchema,
  privacyLevel: z.enum(HighlightTiktokPrivacy),
  allowComment: z.boolean(),
  allowDuet: z.boolean(),
  allowStitch: z.boolean(),
  commercialDisclosure: z.boolean(),
  yourBrand: z.boolean(),
  brandedContent: z.boolean(),
  consentVersion: z.string().max(HIGHLIGHT_CONSENT_VERSION_MAX_CHARS),
  consentAccepted: z.boolean().refine((accepted) => accepted, 'consent is required'),
});

export const highlightTiktokOauthCompleteBodySchema = z.strictObject({
  code: z.string().max(HIGHLIGHT_OAUTH_CODE_MAX_CHARS).regex(HIGHLIGHT_PRINTABLE_TOKEN_PATTERN),
  state: z.string().regex(HIGHLIGHT_OAUTH_STATE_PATTERN),
});

export const highlightTiktokAppBodySchema = z.strictObject({
  clientKey: z.string().regex(HIGHLIGHT_ADMIN_CLIENT_ID_PATTERN),
  clientSecret: z
    .string()
    .max(HIGHLIGHT_CLIENT_SECRET_MAX_CHARS)
    .regex(HIGHLIGHT_PRINTABLE_TOKEN_PATTERN)
    .optional(),
  enabled: z.boolean(),
  audited: z.boolean(),
});

export const highlightTiktokPostsQuerySchema = z.strictObject({
  jobId: highlightPathIdSchema.optional(),
});
