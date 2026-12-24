import { z } from 'zod';

/** TikTok's answers, read as untrusted data: only what we use, bounded. */
const text = (max: number): z.ZodString => z.string().min(1).max(max);

export const highlightTiktokTokenSchema = z.object({
  access_token: text(4096),
  refresh_token: text(4096),
  expires_in: z.number().int().positive(),
  open_id: text(256),
  scope: z.string().max(2048),
});

export const highlightTiktokEnvelopeSchema = z.object({
  data: z.unknown().optional(),
  error: z.union([z.object({ code: z.string().max(200) }), z.string().max(200)]).optional(),
});

export const highlightTiktokUserSchema = z.object({
  user: z.object({ open_id: text(256), display_name: z.string().max(1000) }),
});

export const highlightTiktokCreatorSchema = z.object({
  creator_nickname: z.string().max(1000),
  creator_username: z.string().max(1000),
  creator_avatar_url: z.string().max(4096).optional(),
  privacy_level_options: z.array(z.string().max(100)).max(20),
  comment_disabled: z.boolean(),
  duet_disabled: z.boolean(),
  stitch_disabled: z.boolean(),
  max_video_post_duration_sec: z.number().int().positive(),
});

export const highlightTiktokInitSchema = z.object({ publish_id: text(128) });

export const highlightTiktokStatusSchema = z.object({
  status: text(100),
  fail_reason: z.string().max(200).optional(),
  // TikTok's own spelling.
  publicaly_available_post_id: z.array(z.union([z.number(), z.string().max(100)])).optional(),
});

export const highlightTiktokPullClaimsSchema = z.strictObject({
  p: text(64),
  a: z.number().int().nonnegative(),
  e: z.number().int().positive(),
});
