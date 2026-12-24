import { z } from 'zod';

// invariant(wire): the same hard cap as file-service MAX_FILE_SIZE; a bigger upload is refused there too.
export const MAX_UPLOAD_FILE_MB = 50;
const MAX_FILE_SIZE_BYTES = MAX_UPLOAD_FILE_MB * 1024 * 1024;

export const uploadFileSchema = z.object({
  filename: z
    .string()
    .min(1, 'Filename is required')
    .max(255, 'Filename must be at most 255 characters'),
  mimeType: z
    .string()
    .min(1, 'MIME type is required')
    .max(100, 'MIME type must be at most 100 characters'),
  sizeBytes: z
    .number()
    .min(1, 'File must not be empty')
    .max(MAX_FILE_SIZE_BYTES, `File must be at most ${String(MAX_UPLOAD_FILE_MB)} MB`),
});

export type UploadFileInput = z.infer<typeof uploadFileSchema>;
