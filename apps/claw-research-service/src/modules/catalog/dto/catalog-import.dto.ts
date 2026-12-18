import { z } from 'zod';

import {
  CATALOG_IMPORT_MAX_ROWS,
  CATALOG_IMPORT_REASON_MAX_LENGTH,
  CATALOG_IMPORT_URL_MAX_LENGTH,
} from '../constants/catalog.constants';
import {
  catalogDomainSchema,
  catalogHttpUrlSchema,
  catalogRouteSchema,
  catalogVerdictSchema,
} from './catalog-fields.schema';

const probeSchema = z
  .object({
    url: z.string().trim().max(CATALOG_IMPORT_URL_MAX_LENGTH),
    method: z.string().trim().min(1).max(16),
    verdict: catalogVerdictSchema,
    httpStatus: z.number().int().min(0).max(999).nullable().optional(),
    textChars: z.number().int().min(0).max(100_000_000).nullable().optional(),
    latencyMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
    reason: z.string().trim().max(CATALOG_IMPORT_REASON_MAX_LENGTH).nullable().optional(),
  })
  .strict();

const siteSchema = z
  .object({
    domain: catalogDomainSchema,
    verdict: catalogVerdictSchema,
    route: catalogRouteSchema.nullable().optional(),
    feedUrl: catalogHttpUrlSchema.nullable().optional(),
    probedAt: z.string().datetime().optional(),
    probes: z.array(probeSchema).max(60).default([]),
  })
  .strict();

/** The probe tool's results, already reduced to JSON by `scripts/qa/deep-research-catalog-import.mjs`. */
export const importCatalogProbesSchema = z
  .object({
    runId: z.string().trim().min(1).max(64),
    vantage: z.string().trim().min(1).max(32),
    sites: z.array(siteSchema).min(1).max(CATALOG_IMPORT_MAX_ROWS),
    /** True = scan and check only: nothing is written. The admin screen previews before it imports. */
    dryRun: z.boolean().optional(),
  })
  .strict();

export type ImportCatalogProbesDto = z.infer<typeof importCatalogProbesSchema>;
