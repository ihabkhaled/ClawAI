import { z } from 'zod';

import { VIDEO_PROVIDER_CONNECTORS } from '../../../common/constants';

const VIDEO_PROMPT_MAX_CHARACTERS = 4_000;
// invariant(wire): a body with more pixels than this is not a picture size anyone asks for
const VIDEO_REQUEST_HEIGHT_SANITY_MAX = 10_000;
// invariant(wire): a body with more seconds than this is not a length anyone asks for
const VIDEO_REQUEST_SECONDS_SANITY_MAX = 86_400;

export const generateVideoSchema = z.object({
  prompt: z.string().trim().min(1).max(VIDEO_PROMPT_MAX_CHARACTERS),
  provider: z.string().refine((value) => VIDEO_PROVIDER_CONNECTORS.has(value), {
    message: 'Unsupported video provider',
  }),
  model: z.string().trim().min(1).max(200),
  userId: z.string().min(1).max(100),
  threadId: z.string().max(100).nullish(),
  userMessageId: z.string().max(100).nullish(),
  assistantMessageId: z.string().max(100).nullish(),
  originalPrompt: z.string().max(VIDEO_PROMPT_MAX_CHARACTERS).nullish(),
  /**
   * Whole seconds as the user asked. Absent means the admin default. The only bounds here are a sanity
   * range: whether the model can make that length is answered in words by the service, never by cutting it.
   */
  durationSeconds: z.number().int().min(1).max(VIDEO_REQUEST_SECONDS_SANITY_MAX).optional(),
  aspectRatio: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
  /** The short side in pixels. Absent means the admin default height; a size the model lacks is refused in words. */
  heightPixels: z.number().int().min(1).max(VIDEO_REQUEST_HEIGHT_SANITY_MAX).optional(),
  isAutoMode: z.boolean().default(false),
  /** Image-to-video: a file-service id of an image the user owns. */
  sourceFileId: z.string().min(1).max(100).nullish(),
});

export type GenerateVideoDto = z.infer<typeof generateVideoSchema>;

export const linkVideoAssistantMessageSchema = z.object({
  userId: z.string().min(1).max(100),
  assistantMessageId: z.string().min(1).max(100),
});

export type LinkVideoAssistantMessageDto = z.infer<typeof linkVideoAssistantMessageSchema>;

/** Body of the internal cancel route: the owner the row must belong to. */
export const cancelVideoSchema = z.object({ userId: z.string().min(1).max(100) });

export type CancelVideoDto = z.infer<typeof cancelVideoSchema>;

/** Query of the internal stored-file route: the owner the row must belong to. */
export const storedVideoFileQuerySchema = z.object({ userId: z.string().min(1).max(100) });

export type StoredVideoFileQueryDto = z.infer<typeof storedVideoFileQuerySchema>;
