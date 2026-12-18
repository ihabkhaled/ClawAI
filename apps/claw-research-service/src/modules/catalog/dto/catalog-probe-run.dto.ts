import { z } from 'zod';

import { CATALOG_COUNTRY_CODE_PATTERN } from '../constants/catalog.constants';
import { catalogSourceTypeSchema } from './catalog-fields.schema';

/** Start a catalogue-wide probe, optionally for one country or one kind of site. Unknown keys are refused. */
export const startCatalogProbeRunSchema = z
  .object({
    country: z.string().trim().toUpperCase().regex(CATALOG_COUNTRY_CODE_PATTERN).optional(),
    type: catalogSourceTypeSchema.optional(),
  })
  .strict();

export type StartCatalogProbeRunDto = z.infer<typeof startCatalogProbeRunSchema>;
