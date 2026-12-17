import { z } from 'zod';

import {
  CATALOG_COUNTRY_CODE_PATTERN,
  CATALOG_LANGUAGE_CODE_PATTERN,
  CATALOG_MAX_COUNTRIES,
  CATALOG_MAX_LANGUAGES,
} from '../constants/catalog.constants';
import { catalogSourceTypeSchema } from './catalog-fields.schema';

/** `EG,SA` to `['EG', 'SA']`: a comma list in a query string. */
const commaList = z.string().transform((value) =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0),
);

/** `GET internal/research/catalog/sources?countries=EG,SA&languages=ar&types=NEWS,AGENCY&withFeed=true&limit=40`. */
export const catalogSourcesQuerySchema = z
  .object({
    countries: commaList
      .pipe(
        z
          .array(z.string().toUpperCase().regex(CATALOG_COUNTRY_CODE_PATTERN))
          .max(CATALOG_MAX_COUNTRIES),
      )
      .optional(),
    languages: commaList
      .pipe(
        z
          .array(z.string().toLowerCase().regex(CATALOG_LANGUAGE_CODE_PATTERN))
          .max(CATALOG_MAX_LANGUAGES),
      )
      .optional(),
    types: commaList.pipe(z.array(catalogSourceTypeSchema).max(10)).optional(),
    withFeed: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    limit: z.coerce.number().int().min(1).optional(),
  })
  .strict();

export type CatalogSourcesQueryDto = z.infer<typeof catalogSourcesQuerySchema>;

export const catalogCandidatesQuerySchema = z
  .object({
    countries: catalogSourcesQuerySchema.shape.countries,
    languages: catalogSourcesQuerySchema.shape.languages,
    types: catalogSourcesQuerySchema.shape.types,
    limit: catalogSourcesQuerySchema.shape.limit,
    userId: z.string().trim().min(1).max(64),
    perSource: z.coerce.number().int().min(1).optional(),
  })
  .strict();

export type CatalogCandidatesQueryDto = z.infer<typeof catalogCandidatesQuerySchema>;
