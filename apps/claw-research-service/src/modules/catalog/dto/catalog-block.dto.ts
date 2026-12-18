import { z } from 'zod';

import {
  CATALOG_BLOCK_REASON_MAX_LENGTH,
  CATALOG_BLOCK_REFERENCE_MAX_LENGTH,
} from '../constants/catalog.constants';
import { catalogDomainSchema } from './catalog-fields.schema';

/** Block one domain (and its subdomains) from all reading. The reason is a short note, never page text. */
export const createReadingBlockSchema = z
  .object({
    domain: catalogDomainSchema,
    reason: z.string().trim().min(1).max(CATALOG_BLOCK_REASON_MAX_LENGTH),
    reference: z.string().trim().min(1).max(CATALOG_BLOCK_REFERENCE_MAX_LENGTH).optional(),
  })
  .strict();

export type CreateReadingBlockDto = z.infer<typeof createReadingBlockSchema>;
