import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { SearchProviderStatus } from '../../../common/enums/search-provider-status.enum';
import { encryptString } from '../../../common/utilities/crypto.utility';
import { genericProviderConfigError } from './generic-http-config.utility';
import { configInvalid } from './provider-errors.utility';
import { hostnameOf, isPrivateHostName, isSameVendorHttpsAddress } from './provider-host.utility';
import { publicConfigFor, readTemplateConfig } from './provider-from-template.utility';
import type { CreateProviderFromTemplateDto } from '../dto/search-provider-template.dto';
import type { TemplateConfig } from '../types/search-provider-template.types';
import type { SearchProviderCreateInput, SearchProviderTemplate } from '../../../generated/prisma';

type Overrides = NonNullable<CreateProviderFromTemplateDto['overrides']>;

/** The template's config, or a 400 that says the template cannot be used (an admin edit left it unreadable). */
function requireConfig(template: SearchProviderTemplate): TemplateConfig {
  const config = readTemplateConfig(template);
  if (config === null) {
    throw configInvalid('This template is not readable. Ask an administrator to fix it.');
  }
  return config;
}

/**
 * Only the custom template may point at another host. Every other template keeps its own host over https, so a typed
 * address can never carry the vendor's key somewhere else; a private or metadata host is refused for every template.
 */
function assertOverrideHost(
  config: TemplateConfig,
  template: SearchProviderTemplate,
  override: string | undefined,
): void {
  if (override === undefined) {
    return;
  }
  const host = hostnameOf(override);
  if (host === null || isPrivateHostName(host)) {
    throw configInvalid('The address must be a public https address.');
  }
  if (config.blank !== true && !isSameVendorHttpsAddress(override, template.baseUrl)) {
    throw configInvalid(
      'This template keeps its own host over https; use the custom template for another host.',
    );
  }
}

/** The checked public config and base URL of the new row, or a 400 whose sentence names a path and never a value. */
function checkedShape(
  template: SearchProviderTemplate,
  config: TemplateConfig,
  dto: CreateProviderFromTemplateDto,
): { publicConfig: Record<string, unknown>; baseUrl: string } {
  if (config.blank === true && dto.overrides?.baseUrl === undefined) {
    throw configInvalid('A blank custom provider needs a base URL.');
  }
  const publicConfig = publicConfigFor(config, dto.engineId, dto.overrides?.publicConfig);
  if (publicConfig === null) {
    throw configInvalid('Choose one of the engines this template offers.');
  }
  const baseUrl = dto.overrides?.baseUrl ?? template.baseUrl;
  assertOverrideHost(config, template, dto.overrides?.baseUrl);
  const problem = genericProviderConfigError(
    template.kind === 'GENERIC_HTTP',
    baseUrl,
    publicConfig,
  );
  if (problem !== null) {
    throw configInvalid(problem);
  }
  return { publicConfig, baseUrl };
}

function priceOf(
  template: SearchProviderTemplate,
  overrides: Overrides | undefined,
): number | null {
  return overrides?.costMicroUsdPerCall === undefined
    ? template.costMicroUsdPerCall
    : overrides.costMicroUsdPerCall;
}

/**
 * What a new row made from a template holds. The key is encrypted here and leaves no other trace; a row made with a key
 * is switched on, one without is off and shows "needs key". Throws a 400 for anything the template or the admin got wrong.
 */
export function providerFromTemplate(
  template: SearchProviderTemplate,
  dto: CreateProviderFromTemplateDto,
): SearchProviderCreateInput {
  const { publicConfig, baseUrl } = checkedShape(template, requireConfig(template), dto);
  const hasKey = dto.apiKey !== undefined;
  const overrides = dto.overrides;
  return {
    kind: template.kind as SearchProviderCreateInput['kind'],
    name: dto.name,
    description: dto.description ?? template.description,
    baseUrl,
    encryptedSecret: hasKey ? encryptString(JSON.stringify({ apiKey: dto.apiKey })) : null,
    secretVersion: hasKey ? 1 : 0,
    enabled: dto.enabled ?? hasKey,
    status: hasKey ? SearchProviderStatus.ACTIVE : SearchProviderStatus.DISABLED,
    priority: overrides?.priority ?? template.defaultPriority,
    publicConfig: toInputJson(publicConfig),
    allowlistDomains: overrides?.allowlistDomains ?? [],
    blocklistDomains: overrides?.blocklistDomains ?? [],
    timeoutMs: overrides?.timeoutMs ?? template.timeoutMs,
    purpose: template.purpose,
    vendor: template.vendor,
    deepResearchOnly: template.deepResearchOnly,
    costMicroUsdPerCall: priceOf(template, overrides),
    templateId: template.id,
  };
}
