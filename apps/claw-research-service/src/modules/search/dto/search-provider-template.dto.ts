import { z } from 'zod';

import { templateConfigSchema } from '../schemas/template-config.schema';
import { searchProviderPublicConfigSchema } from './search-provider-public-config.dto';

const apiKey = z.string().trim().min(1).max(4096);
const providerName = z.string().trim().min(2).max(80);
const engineId = z.string().trim().min(1).max(40);
const vendorSlug = z.string().regex(/^[a-z0-9-]{1,40}$/u);

/** Create a provider from a template: simple mode is `templateId`, `name`, `apiKey` (and `engineId` when the template has engines). */
export const createProviderFromTemplateSchema = z.strictObject({
  templateId: z.string().min(1).max(64),
  name: providerName,
  apiKey: apiKey.optional(),
  engineId: engineId.optional(),
  description: z.string().max(500).optional(),
  enabled: z.boolean().optional(),
  overrides: z
    .strictObject({
      baseUrl: z.string().url().max(500).optional(),
      publicConfig: searchProviderPublicConfigSchema.optional(),
      priority: z.number().int().min(0).max(1000).optional(),
      timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
      allowlistDomains: z.array(z.string().max(256)).max(50).optional(),
      blocklistDomains: z.array(z.string().max(256)).max(50).optional(),
      costMicroUsdPerCall: z.number().int().min(0).max(100_000_000).nullable().optional(),
    })
    .optional(),
});
export type CreateProviderFromTemplateDto = z.infer<typeof createProviderFromTemplateSchema>;

export const duplicateProviderSchema = z.strictObject({
  name: providerName,
  engineId: engineId.optional(),
});
export type DuplicateProviderDto = z.infer<typeof duplicateProviderSchema>;

/** One key entered once for a vendor: it replaces the key of every row of that vendor. */
export const vendorKeySchema = z.strictObject({
  vendor: vendorSlug,
  apiKey,
  enableDefaults: z.boolean().optional(),
});
export type VendorKeyDto = z.infer<typeof vendorKeySchema>;

/**
 * What an administrator may change on a template. Every field is optional; `config` replaces the whole config and is checked
 * by the service (shape, no secret-shaped value, a readable mapping). A template is never created or deleted here.
 */
export const updateProviderTemplateSchema = z.strictObject({
  label: z.string().trim().min(2).max(80).optional(),
  description: z.string().max(500).nullable().optional(),
  baseUrl: z.string().url().max(500).optional(),
  timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
  defaultPriority: z.number().int().min(0).max(1000).optional(),
  costMicroUsdPerCall: z.number().int().min(0).max(100_000_000).nullable().optional(),
  deepResearchOnly: z.boolean().optional(),
  enabled: z.boolean().optional(),
  config: templateConfigSchema.optional(),
});
export type UpdateProviderTemplateDto = z.infer<typeof updateProviderTemplateSchema>;
