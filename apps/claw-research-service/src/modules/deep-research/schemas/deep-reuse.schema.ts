import { z } from 'zod';

import { ResearchSourceType } from '../../../generated/prisma';

export const deepReuseEntrySchema = z.object({
  url: z.string().max(2048),
  sourceType: z.nativeEnum(ResearchSourceType),
  publishedAt: z.string().datetime().nullable(),
  language: z.string().max(35).nullable(),
  country: z.string().max(8).nullable(),
});
