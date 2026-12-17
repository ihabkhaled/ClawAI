import type { SearchProviderPurpose } from '../../../generated/prisma';

/** One engine a template offers (for example Bing on a vendor that serves several). The overlay is merged into the row's public config. */
export type TemplateEngine = {
  id: string;
  label: string;
  overlay: Record<string, unknown>;
};

/** The `config` column of a template: what is copied into a new row's public config, never a key. */
export type TemplateConfig = {
  publicConfig: Record<string, unknown>;
  engines?: TemplateEngine[];
  /** False for a provider that needs no key (a self-hosted engine). Default true. */
  needsKey?: boolean;
  /** True for the blank custom template: the admin must give the base URL and the mapping. */
  blank?: boolean;
};

/** A template as the seed holds it, before it is a row. */
export type SearchProviderTemplateSeed = {
  slug: string;
  vendor: string;
  label: string;
  description: string;
  kind: string;
  purpose: SearchProviderPurpose;
  baseUrl: string;
  config: TemplateConfig;
  platform?: string;
  deepResearchOnly: boolean;
  costMicroUsdPerCall: number | null;
  timeoutMs: number;
  defaultPriority: number;
  sortOrder: number;
};

/** A provider row the seed makes, switched off and without a key. */
export type SearchProviderSeedRow = {
  name: string;
  description: string;
  templateSlug: string;
  engineId?: string;
  /** Part of the default plan: switched on when its vendor key is entered with "switch on the default engines". */
  defaultOn: boolean;
};

/** What the admin sees of a template: no config internals beyond what the form needs. */
export type SearchProviderTemplateView = {
  id: string;
  slug: string;
  vendor: string;
  label: string;
  description: string | null;
  kind: string;
  baseUrl: string;
  /** The overlay is what choosing the engine merges into a row's public config (no key, no secret). */
  engines: Array<{ id: string; label: string; overlay: Record<string, unknown> }>;
  needsKey: boolean;
  blank: boolean;
  isSystem: boolean;
  /** False when an administrator switched the template off: it is not offered when adding a provider. */
  enabled: boolean;
  timeoutMs: number;
  defaultPriority: number;
  costMicroUsdPerCall: number | null;
};

/** One template with its config, for the template edit dialog. The config holds no key and a save refuses one. */
export type SearchProviderTemplateDetail = SearchProviderTemplateView & {
  config: TemplateConfig;
  deepResearchOnly: boolean;
};

/** A Serpent request mapping as the seed builds it (sections are plain objects). */
export type SerpentMapping = Record<string, unknown> & {
  request: Record<string, unknown>;
  paging: Record<string, unknown>;
};
