import {
  STT_CONTEXT_WIRE_MAX_CHARS,
  STT_LANGUAGE_HINT_WIRE_MAX_CHARS,
} from '../constants/stt-accuracy.constants';
import { z } from 'zod';
import { FilePurpose } from '../../../generated/prisma';
import {
  IMAGE_MASK_MAX_BYTES,
  IMAGE_MASK_MIME_TYPE,
  IMAGE_MASK_REFUSAL_MESSAGE,
} from '../constants/image-mask.constants';
import { MAX_FILE_SIZE } from '../types/files.types';

export const uploadFileSchema = z
  .object({
    filename: z
      .string()
      .min(1, 'Filename is required')
      .max(255, 'Filename must be at most 255 characters'),
    // Which types are accepted is FilesService's rule: it refuses with INVALID_MIME_TYPE, a code the
    // client can translate. A pipe refusal here is a bare "Validation failed".
    mimeType: z
      .string()
      .min(1, 'MIME type is required')
      .max(100, 'MIME type must be at most 100 characters'),
    sizeBytes: z
      .number()
      .int()
      .min(1, 'File size must be at least 1 byte')
      .max(MAX_FILE_SIZE, `File size must be at most ${MAX_FILE_SIZE} bytes (50MB)`),
    content: z.string().max(70000000, 'Content must be at most 70000000 characters').optional(),
    // An IMAGE_MASK is scanned and owned like every upload; only the owner's list leaves it out.
    // WEB_PICTURE is not a choice here: only the internal store route makes one.
    purpose: z.enum([FilePurpose.LIBRARY, FilePurpose.IMAGE_MASK]).optional(),
    // Optional speech hints for an audio or video upload (2026-12-16): the spoken language as a BCP-47 tag and
    // short background text (a title, recent thread text). Untrusted: cleaned and bounded before any model sees it.
    sttLanguageHint: z.string().max(STT_LANGUAGE_HINT_WIRE_MAX_CHARS).optional(),
    sttContext: z.string().max(STT_CONTEXT_WIRE_MAX_CHARS).optional(),
  })
  .refine(
    (dto) =>
      dto.purpose !== FilePurpose.IMAGE_MASK ||
      (dto.mimeType === IMAGE_MASK_MIME_TYPE && dto.sizeBytes <= IMAGE_MASK_MAX_BYTES),
    { path: ['purpose'], message: IMAGE_MASK_REFUSAL_MESSAGE },
  );

export type UploadFileDto = z.infer<typeof uploadFileSchema>;
