import { z } from 'zod';

// invariant(wire): our ids are far shorter than this
const ID_MAX = 100;

export const videoProjectIdParamSchema = z.string().min(1).max(ID_MAX);

export const listVideoProjectsQuerySchema = z.object({
  cursor: z.string().min(1).max(ID_MAX).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type ListVideoProjectsQueryDto = z.infer<typeof listVideoProjectsQuerySchema>;

export const ownerQuerySchema = z.object({ userId: z.string().min(1).max(ID_MAX) });
export type OwnerQueryDto = z.infer<typeof ownerQuerySchema>;

// chat-service asks after a create that got no answer.
export const projectByKeyQuerySchema = ownerQuerySchema.extend({
  idempotencyKey: z.string().min(1).max(128),
});
export type ProjectByKeyQueryDto = z.infer<typeof projectByKeyQuerySchema>;

// An older chat-service names no user.
export const directorLimitsQuerySchema = ownerQuerySchema.partial();

// invariant(wire): wire limits of one create body; the real limits are the admin settings checked in the service.
const IDEMPOTENCY_KEY_MAX = 128;
// invariant(wire): bound of one field of the create body
const TITLE_MAX = 120;
// invariant(wire): bound of one list of the create body
const ASSET_IDS_MAX = 50;
// invariant(wire): the longest language tag the standard allows
const LANGUAGE_MAX = 35;
// invariant(wire): bound of one field of the create body, the real limit is a setting
const REQUEST_TEXT_MAX = 20_000;

export const createVideoProjectSchema = z.object({
  userId: z.string().min(1).max(ID_MAX),
  requestText: z.string().max(REQUEST_TEXT_MAX).optional(),
  idempotencyKey: z.string().min(1).max(IDEMPOTENCY_KEY_MAX),
  threadId: z.string().min(1).max(ID_MAX).optional(),
  userMessageId: z.string().min(1).max(ID_MAX).optional(),
  look: z.enum(['FILMED', 'DRAWN']),
  bestQuality: z.boolean().default(false),
  title: z.string().trim().min(1).max(TITLE_MAX).optional(),
  language: z.string().min(2).max(LANGUAGE_MAX),
  shape: z.enum(['16:9', '9:16', '1:1']),
  height: z.union([z.literal(360), z.literal(480), z.literal(720), z.literal(1080)]).optional(),
  seconds: z.number().int().min(1).max(86_400),
  voice: z.boolean().default(false),
  music: z.boolean().default(false),
  captions: z.boolean().default(false),
  storyboard: z.unknown(),
  assetIds: z.array(z.string().min(1).max(64)).max(ASSET_IDS_MAX).optional(),
  /** Wait for Start at any price: several answers to one message each show theirs first. */
  confirmFirst: z.boolean().optional(),
  /** Epoch ms after which the caller no longer waits for the answer: a later project waits for Start. */
  startBy: z.number().int().positive().optional(),
});
export type CreateVideoProjectDto = z.infer<typeof createVideoProjectSchema>;

export const preflightVideoProjectSchema = createVideoProjectSchema
  .pick({
    userId: true,
    look: true,
    shape: true,
    height: true,
    seconds: true,
    voice: true,
    music: true,
  })
  .extend({ longestSeconds: createVideoProjectSchema.shape.seconds });
export type PreflightVideoProjectDto = z.infer<typeof preflightVideoProjectSchema>;

export const linkVideoProjectMessageSchema = z.object({
  userId: z.string().min(1).max(ID_MAX),
  assistantMessageId: z.string().min(1).max(ID_MAX),
});
export type LinkVideoProjectMessageDto = z.infer<typeof linkVideoProjectMessageSchema>;
