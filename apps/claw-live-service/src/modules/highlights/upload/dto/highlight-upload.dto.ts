import { z } from 'zod';

import { HIGHLIGHT_UPLOAD_EXTENSION_MAX_CHARS } from '../constants/highlight-upload-text.constants';

/** `POST /highlights/uploads`. The file name is not a field: it is never sent, stored or logged. */
export const highlightCreateUploadBodySchema = z.strictObject({
  sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  extension: z.string().min(1).max(HIGHLIGHT_UPLOAD_EXTENSION_MAX_CHARS),
});
