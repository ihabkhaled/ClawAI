import { templateConfigSchema } from '../schemas/template-config.schema';
import type {
  SearchProviderTemplateView,
  TemplateConfig,
} from '../types/search-provider-template.types';
import { deepMergeConfig } from './deep-merge-config.utility';
import type { SearchProviderTemplate } from '../../../generated/prisma';

/** The template's config, or null when an admin edit left it unreadable. */
export function readTemplateConfig(
  template: Pick<SearchProviderTemplate, 'config'>,
): TemplateConfig | null {
  const parsed = templateConfigSchema.safeParse(template.config);
  return parsed.success ? parsed.data : null;
}

/** The public config a new row starts with: the template's, then the engine's overlay, then the admin's own overrides. */
export function publicConfigFor(
  config: TemplateConfig,
  engineId: string | undefined,
  overrides: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  let merged = deepMergeConfig({}, config.publicConfig);
  if (config.engines !== undefined && config.engines.length > 0) {
    const chosen = config.engines.find((candidate) => candidate.id === engineId);
    if (chosen === undefined) {
      return null;
    }
    merged = deepMergeConfig(merged, chosen.overlay);
  }
  return overrides === undefined ? merged : deepMergeConfig(merged, overrides);
}

export function templateView(template: SearchProviderTemplate): SearchProviderTemplateView | null {
  const config = readTemplateConfig(template);
  if (config === null) {
    return null;
  }
  return {
    id: template.id,
    slug: template.slug,
    vendor: template.vendor,
    label: template.label,
    description: template.description,
    kind: template.kind,
    baseUrl: template.baseUrl,
    engines: (config.engines ?? []).map(({ id, label, overlay }) => ({ id, label, overlay })),
    needsKey: config.needsKey ?? true,
    blank: config.blank ?? false,
    isSystem: template.isSystem,
    enabled: template.enabled,
    timeoutMs: template.timeoutMs,
    defaultPriority: template.defaultPriority,
    costMicroUsdPerCall: template.costMicroUsdPerCall,
  };
}
