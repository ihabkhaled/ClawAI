import { z } from 'zod';

import { ResearchProbeVerdict } from '../../../generated/prisma';
import {
  CATALOG_COUNTRY_CODE_PATTERN,
  CATALOG_DEFAULT_PAGE_SIZE,
  CATALOG_LANGUAGE_CODE_PATTERN,
  CATALOG_PAGE_SIZES,
  CATALOG_SEARCH_MAX_LENGTH,
} from '../constants/catalog.constants';
import { catalogSourceTypeSchema } from './catalog-fields.schema';

export const CATALOG_UNPROBED_FILTER = 'UNPROBED';

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Query string of the admin table: paged (10, 25, 50, 100), searched and filtered. Unknown keys are refused. */
export const catalogListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    limit: z.coerce
      .number()
      .int()
      .refine((value) => CATALOG_PAGE_SIZES.includes(value), {
        message: 'Page size must be 10, 20, 25, 50 or 100',
      })
      .default(CATALOG_DEFAULT_PAGE_SIZE),
    q: z.string().trim().max(CATALOG_SEARCH_MAX_LENGTH).optional(),
    country: z.string().trim().toUpperCase().regex(CATALOG_COUNTRY_CODE_PATTERN).optional(),
    language: z.string().trim().toLowerCase().regex(CATALOG_LANGUAGE_CODE_PATTERN).optional(),
    type: catalogSourceTypeSchema.optional(),
    verdict: z
      .union([z.nativeEnum(ResearchProbeVerdict), z.literal(CATALOG_UNPROBED_FILTER)])
      .optional(),
    enabled: flag.optional(),
  })
  .strict();

export type CatalogListQueryDto = z.infer<typeof catalogListQuerySchema>;
