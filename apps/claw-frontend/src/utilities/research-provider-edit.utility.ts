import {
  RESEARCH_PROVIDER_API_KEY_FIELD,
  RESEARCH_PROVIDER_API_KEY_MAX,
  RESEARCH_PROVIDER_BASE_URL_MAX,
  RESEARCH_PROVIDER_CONFIG_INVALID_CODE,
  RESEARCH_PROVIDER_DOMAIN_MAX_CHARS,
  RESEARCH_PROVIDER_DOMAINS_MAX,
  RESEARCH_PROVIDER_ERROR_KEYS,
  RESEARCH_PROVIDER_KEY_REQUIRED_CODE,
  RESEARCH_PROVIDER_NAME_MAX,
  RESEARCH_PROVIDER_NAME_MIN,
  RESEARCH_PROVIDER_PRIORITY_MAX,
  RESEARCH_PROVIDER_PRIORITY_MIN,
  RESEARCH_PROVIDER_STATUS_BAD_REQUEST,
  RESEARCH_PROVIDER_STATUS_CONFLICT,
  RESEARCH_PROVIDER_STATUS_NOT_FOUND,
  RESEARCH_PROVIDER_TIMEOUT_MAX_MS,
  RESEARCH_PROVIDER_TIMEOUT_MIN_MS,
} from '@/constants/research-provider-edit.constants';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  ResearchProviderEditForm,
  UpdateResearchProviderRequest,
} from '@/types/research-provider-edit.types';
import type { ResearchProviderTemplateEngine } from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import {
  applyEngine,
  currentEngineId,
  mappingText,
  parseMappingText,
} from '@/utilities/research-provider-admin.utility';

/** One domain per line (commas also split), trimmed, empty lines dropped, repeats dropped. */
export function parseDomainList(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[\n,]/)) {
    const domain = part.trim();
    if (domain.length > 0) {
      seen.add(domain);
    }
  }
  return [...seen];
}

/** The form a provider opens with. The key is never read back: the field starts empty. */
export function toResearchProviderEditForm(
  provider: SanitizedResearchProvider,
  engines: readonly ResearchProviderTemplateEngine[] = [],
): ResearchProviderEditForm {
  return {
    name: provider.name,
    baseUrl: provider.baseUrl,
    apiKey: '',
    enabled: provider.enabled,
    priority: String(provider.priority),
    timeoutMs: String(provider.timeoutMs),
    allowlistDomains: provider.allowlistDomains.join('\n'),
    blocklistDomains: provider.blocklistDomains.join('\n'),
    engineId: currentEngineId(provider.publicConfig, engines),
    mappingJson: mappingText(provider.publicConfig),
  };
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function parseWhole(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Only what the admin changed, against the provider as it was when the dialog opened. A field left
 * alone is never sent, and the key is sent only when a new one was typed, so a save can never wipe
 * a stored key or overwrite a setting somebody else changed meanwhile.
 */
export function buildResearchProviderUpdate(
  original: SanitizedResearchProvider,
  form: ResearchProviderEditForm,
  engines: readonly ResearchProviderTemplateEngine[] = [],
): UpdateResearchProviderRequest {
  const body: UpdateResearchProviderRequest = {};
  const name = form.name.trim();
  if (name !== original.name) {
    body.name = name;
  }
  const baseUrl = form.baseUrl.trim();
  if (baseUrl !== original.baseUrl) {
    body.baseUrl = baseUrl;
  }
  const apiKey = form.apiKey.trim();
  if (apiKey.length > 0) {
    body.secretConfig = { [RESEARCH_PROVIDER_API_KEY_FIELD]: apiKey };
  }
  if (form.enabled !== original.enabled) {
    body.enabled = form.enabled;
  }
  const priority = parseWhole(form.priority);
  if (priority !== null && priority !== original.priority) {
    body.priority = priority;
  }
  const timeoutMs = parseWhole(form.timeoutMs);
  if (timeoutMs !== null && timeoutMs !== original.timeoutMs) {
    body.timeoutMs = timeoutMs;
  }
  const allow = parseDomainList(form.allowlistDomains);
  if (!sameList(allow, original.allowlistDomains)) {
    body.allowlistDomains = allow;
  }
  const block = parseDomainList(form.blocklistDomains);
  if (!sameList(block, original.blocklistDomains)) {
    body.blocklistDomains = block;
  }
  const publicConfig = nextPublicConfig(original, form, engines);
  if (JSON.stringify(publicConfig) !== JSON.stringify(original.publicConfig)) {
    body.publicConfig = publicConfig;
  }
  return body;
}

/** The row's public config after the edit: the typed mapping, then the chosen engine's overlay. Unchanged fields change nothing. */
function nextPublicConfig(
  original: SanitizedResearchProvider,
  form: ResearchProviderEditForm,
  engines: readonly ResearchProviderTemplateEngine[],
): Record<string, unknown> {
  let next: Record<string, unknown> = original.publicConfig;
  if (form.mappingJson.trim() !== mappingText(original.publicConfig).trim()) {
    const mapping = parseMappingText(form.mappingJson);
    next = mapping === undefined ? withoutMapping(next) : { ...next, mapping: mapping ?? {} };
  }
  if (form.engineId !== '' && form.engineId !== currentEngineId(original.publicConfig, engines)) {
    next = applyEngine(next, engines, form.engineId);
  }
  return next;
}

function withoutMapping(config: Record<string, unknown>): Record<string, unknown> {
  const { mapping: _dropped, ...rest } = config;
  return rest;
}

function between(value: number | null, min: number, max: number): boolean {
  return value !== null && value >= min && value <= max;
}

function domainsValid(text: string): boolean {
  const list = parseDomainList(text);
  return (
    list.length <= RESEARCH_PROVIDER_DOMAINS_MAX &&
    list.every((domain) => domain.length <= RESEARCH_PROVIDER_DOMAIN_MAX_CHARS)
  );
}

function hostOf(address: string): string | null {
  try {
    return new URL(address).host.toLowerCase();
  } catch {
    return null;
  }
}

/** True when the address now points at another host while the provider keeps a stored key and no new key was typed. */
export function needsKeyForNewHost(
  original: SanitizedResearchProvider,
  form: ResearchProviderEditForm,
): boolean {
  return (
    original.hasSecret &&
    form.apiKey.trim().length === 0 &&
    hostOf(form.baseUrl.trim()) !== hostOf(original.baseUrl)
  );
}

/** The i18n key of the first thing wrong with the typed values, or null when they can be sent. */
export function researchProviderEditValidationKey(
  form: ResearchProviderEditForm,
  original?: SanitizedResearchProvider,
): string | null {
  if (original !== undefined && needsKeyForNewHost(original, form)) {
    return RESEARCH_PROVIDER_ERROR_KEYS.keyForNewHost;
  }
  const name = form.name.trim();
  if (name.length < RESEARCH_PROVIDER_NAME_MIN || name.length > RESEARCH_PROVIDER_NAME_MAX) {
    return RESEARCH_PROVIDER_ERROR_KEYS.nameLength;
  }
  const baseUrl = form.baseUrl.trim();
  if (baseUrl.length > RESEARCH_PROVIDER_BASE_URL_MAX || !isHttpUrl(baseUrl)) {
    return RESEARCH_PROVIDER_ERROR_KEYS.baseUrl;
  }
  if (form.apiKey.trim().length > RESEARCH_PROVIDER_API_KEY_MAX) {
    return RESEARCH_PROVIDER_ERROR_KEYS.apiKey;
  }
  if (
    !between(
      parseWhole(form.priority),
      RESEARCH_PROVIDER_PRIORITY_MIN,
      RESEARCH_PROVIDER_PRIORITY_MAX,
    )
  ) {
    return RESEARCH_PROVIDER_ERROR_KEYS.priority;
  }
  if (
    !between(
      parseWhole(form.timeoutMs),
      RESEARCH_PROVIDER_TIMEOUT_MIN_MS,
      RESEARCH_PROVIDER_TIMEOUT_MAX_MS,
    )
  ) {
    return RESEARCH_PROVIDER_ERROR_KEYS.timeout;
  }
  if (!domainsValid(form.allowlistDomains) || !domainsValid(form.blocklistDomains)) {
    return RESEARCH_PROVIDER_ERROR_KEYS.domains;
  }
  if (parseMappingText(form.mappingJson) === null) {
    return RESEARCH_PROVIDER_ERROR_KEYS.mappingJson;
  }
  return null;
}

/** A failed save in words: a taken name, values refused, a provider that is gone, or anything else. Never the server's text. */
export function researchProviderSaveErrorKey(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code === RESEARCH_PROVIDER_KEY_REQUIRED_CODE) {
      return RESEARCH_PROVIDER_ERROR_KEYS.keyForNewHost;
    }
    if (error.status === RESEARCH_PROVIDER_STATUS_CONFLICT) {
      return RESEARCH_PROVIDER_ERROR_KEYS.nameTaken;
    }
    if (error.code === RESEARCH_PROVIDER_CONFIG_INVALID_CODE) {
      return RESEARCH_PROVIDER_ERROR_KEYS.configInvalid;
    }
    if (error.status === RESEARCH_PROVIDER_STATUS_BAD_REQUEST) {
      return RESEARCH_PROVIDER_ERROR_KEYS.invalid;
    }
    if (error.status === RESEARCH_PROVIDER_STATUS_NOT_FOUND) {
      return RESEARCH_PROVIDER_ERROR_KEYS.gone;
    }
  }
  return RESEARCH_PROVIDER_ERROR_KEYS.saveFailed;
}

/** Providers whose name, kind or address contains the typed text (case ignored). Blank keeps all. */
export function filterResearchProviders(
  providers: readonly SanitizedResearchProvider[],
  query: string,
): SanitizedResearchProvider[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [...providers];
  }
  return providers.filter((provider) =>
    [provider.name, provider.kind, provider.baseUrl].some((text) =>
      text.toLowerCase().includes(needle),
    ),
  );
}
