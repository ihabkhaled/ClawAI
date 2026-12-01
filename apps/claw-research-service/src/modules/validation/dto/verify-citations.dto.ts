import { z } from 'zod';

import {
  CITATION_MAX_PER_REQUEST,
  CITATION_QUOTE_MAX_CHARS,
  CITATION_URL_MAX_CHARS,
} from '../constants/notes.constants';

export const verifyCitationsSchema = z.object({
  userId: z.string().min(1).max(64),
  runId: z.string().min(1).max(64),
  citations: z
    .array(
      z.object({
        url: z.string().min(1).max(CITATION_URL_MAX_CHARS),
        quote: z.string().min(1).max(CITATION_QUOTE_MAX_CHARS).optional(),
      }),
    )
    .min(1)
    .max(CITATION_MAX_PER_REQUEST),
});

export type VerifyCitationsDto = z.infer<typeof verifyCitationsSchema>;
