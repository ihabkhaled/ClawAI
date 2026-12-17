import { z } from 'zod';

import { ResearchOwnershipLabel } from '../../../generated/prisma';
import {
  catalogCountriesSchema,
  catalogDomainSchema,
  catalogHttpUrlSchema,
  catalogLanguagesSchema,
  catalogNameSchema,
  catalogOwnershipLabelSchema,
  catalogOwnershipSourceSchema,
  catalogSourceTypeSchema,
} from './catalog-fields.schema';

/** A label other than UNKNOWN is shown to the reader, so it must name where it comes from. */
function labelNeedsSource(row: {
  ownershipLabel?: ResearchOwnershipLabel;
  ownershipSource?: string | null;
}): boolean {
  return (
    row.ownershipLabel === undefined ||
    row.ownershipLabel === ResearchOwnershipLabel.UNKNOWN ||
    (row.ownershipSource !== undefined && row.ownershipSource !== null)
  );
}

const LABEL_NEEDS_SOURCE_MESSAGE = {
  message: 'An ownership label other than UNKNOWN needs its source',
  path: ['ownershipSource'],
};

export const createCatalogSourceSchema = z
  .object({
    domain: catalogDomainSchema,
    name: catalogNameSchema.optional(),
    sourceType: catalogSourceTypeSchema.default('OTHER'),
    countries: catalogCountriesSchema.default([]),
    languages: catalogLanguagesSchema.default([]),
    ownershipLabel: catalogOwnershipLabelSchema.default('UNKNOWN'),
    ownershipSource: catalogOwnershipSourceSchema.nullable().optional(),
    feedUrl: catalogHttpUrlSchema.nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .strict()
  .refine(labelNeedsSource, LABEL_NEEDS_SOURCE_MESSAGE);

export type CreateCatalogSourceDto = z.infer<typeof createCatalogSourceSchema>;

export const updateCatalogSourceSchema = z
  .object({
    name: catalogNameSchema,
    sourceType: catalogSourceTypeSchema,
    countries: catalogCountriesSchema,
    languages: catalogLanguagesSchema,
    ownershipLabel: catalogOwnershipLabelSchema,
    ownershipSource: catalogOwnershipSourceSchema.nullable(),
    feedUrl: catalogHttpUrlSchema.nullable(),
    enabled: z.boolean(),
  })
  .partial()
  .strict()
  .refine((dto) => Object.keys(dto).length > 0, { message: 'Nothing to change' });

export type UpdateCatalogSourceDto = z.infer<typeof updateCatalogSourceSchema>;
