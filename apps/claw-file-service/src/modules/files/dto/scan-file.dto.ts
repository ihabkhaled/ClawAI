import { z } from 'zod';

/**
 * ADR-262 — `POST /internal/files/scan`: bytes another service holds (and may store itself) checked by the
 * whole upload pipeline, nothing kept here. `filename` and `mimeType` are exactly what the caller will
 * store the file under, so the name and magic-byte checks judge the same thing. At most 15 MB decoded.
 */
export const scanFileSchema = z
  .object({
    filename: z.string().min(1).max(255),
    mimeType: z.string().min(1).max(127),
    // No max here on purpose: the size is judged by `scanBytes` (413 `SCAN_PAYLOAD_TOO_LARGE`, before any decode),
    // a clearer answer than a 400. The outer bound is the 75 MB JSON parser in main.ts.
    contentBase64: z.string().min(1),
  })
  .strict();

export type ScanFileDto = z.infer<typeof scanFileSchema>;
