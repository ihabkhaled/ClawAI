import { z } from 'zod';

import {
  IMAGE_ADDITIONAL_REFERENCES_BODY_MAX,
  IMAGE_REFERENCE_FILE_ID_MAX_LENGTH,
  IMAGE_REFERENCE_MAX_BASE64_LENGTH,
} from '../constants/image-reference.constants';

/**
 * Body of `POST /internal/images/generate` (service token only).
 *
 * `threadId` / `userMessageId` / `assistantMessageId` tie the row to the chat
 * turn that asked for it; chat-service sends the ids it has at dispatch.
 * `referenceFileId` names the file-service upload the reference bytes came
 * from, so a retry can read the same image back.
 */
export const generateImageSchema = z.object({
  prompt: z.string().min(1).max(4000),
  provider: z.string().min(1).max(50),
  model: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  threadId: z.string().max(100).optional(),
  userMessageId: z.string().max(100).optional(),
  assistantMessageId: z.string().max(100).optional(),
  width: z.number().int().min(256).max(4096).optional(),
  height: z.number().int().min(256).max(4096).optional(),
  quality: z.string().max(20).optional(),
  style: z.string().max(20).optional(),
  isAutoMode: z.boolean().optional(),
  referenceImageBase64: z.string().max(IMAGE_REFERENCE_MAX_BASE64_LENGTH).optional(),
  referenceImageMimeType: z.string().max(50).optional(),
  referenceFileId: z.string().min(1).max(IMAGE_REFERENCE_FILE_ID_MAX_LENGTH).optional(),
  // Further pictures beside the main reference, in the order attached. The same kind of bytes as
  // the main one (an attachment chat-service read back from file-service, scanned when stored).
  // The count a provider takes is checked at the call (`TOO_MANY_REFERENCES`); this only bounds
  // the body.
  additionalReferences: z
    .array(
      z.object({
        base64: z.string().min(1).max(IMAGE_REFERENCE_MAX_BASE64_LENGTH),
        mimeType: z.string().max(50).optional(),
        fileId: z.string().min(1).max(IMAGE_REFERENCE_FILE_ID_MAX_LENGTH).optional(),
      }),
    )
    .max(IMAGE_ADDITIONAL_REFERENCES_BODY_MAX)
    .optional(),
  // The user's words before a reference-image rewrite (pack §79); debugging only.
  originalPrompt: z.string().min(1).max(4000).optional(),
  // A PNG alpha mask stored in file-service (pack §81). Needs a reference image.
  maskFileId: z.string().min(1).max(IMAGE_REFERENCE_FILE_ID_MAX_LENGTH).optional(),
});

export type GenerateImageDto = z.infer<typeof generateImageSchema>;

/**
 * Body of `POST /internal/images/:generationId/assistant-message`: chat links
 * the assistant message it stored for this generation's card. `userId` is the
 * owner the rows must belong to.
 */
export const linkAssistantMessageSchema = z.object({
  userId: z.string().min(1).max(100),
  assistantMessageId: z.string().min(1).max(100),
});

export type LinkAssistantMessageDto = z.infer<typeof linkAssistantMessageSchema>;

/** Body of the internal cancel route: the owner the row must belong to. */
export const cancelImageSchema = z.object({ userId: z.string().min(1).max(100) });

export type CancelImageDto = z.infer<typeof cancelImageSchema>;

/** Query of the internal stored-file route: the owner the row must belong to. */
export const storedImageFileQuerySchema = z.object({ userId: z.string().min(1).max(100) });

export type StoredImageFileQueryDto = z.infer<typeof storedImageFileQuerySchema>;

export const listImagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListImagesQueryDto = z.infer<typeof listImagesQuerySchema>;

/**
 * Body of `POST /images/:id/retry-alternate` (and its internal twin). Both
 * fields optional: omitted, the service walks `IMAGE_FALLBACK_CHAIN`.
 */
export const retryAlternateImageSchema = z
  .object({
    provider: z.string().min(1).max(50).optional(),
    model: z.string().min(1).max(100).optional(),
  })
  .default({});

export type RetryAlternateImageDto = z.infer<typeof retryAlternateImageSchema>;
