import {
  RESEARCH_PROVIDER_KIND_BRANDS,
  RESEARCH_PROVIDER_KIND_TEXT_KEYS,
  RESEARCH_PROVIDER_STATUS_TEXT_KEYS,
  RESEARCH_VENDOR_DISPLAY_NAMES,
} from '@/constants/research-provider-template.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ResearchProviderTemplate,
  ResearchProviderTemplateEngine,
  ResearchVendorKeyState,
} from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import { researchProviderKindLabel } from '@/utilities/research-provider-kind.utility';

const MICRO_USD_PER_USD = 1_000_000; // invariant(unit): the wire sends millionths of a dollar

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when everything in `part` is found, with the same values, in `whole` (objects compared key by key). */
function contains(whole: unknown, part: unknown): boolean {
  if (!isObject(part)) {
    return JSON.stringify(whole) === JSON.stringify(part);
  }
  return (
    isObject(whole) && Object.entries(part).every(([key, value]) => contains(whole[key], value))
  );
}

/** `base` with `overlay` merged in, key by key; an overlay value that is not an object replaces. Neither input changes. */
export function mergeConfig(base: Json, overlay: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const current = out[key];
    out[key] = isObject(current) && isObject(value) ? mergeConfig(current, value) : value;
  }
  return out;
}

/** The engine a row is on: the first one whose overlay is found in the row's public config, or '' (none, or not a template row). */
export function currentEngineId(
  publicConfig: Json,
  engines: readonly ResearchProviderTemplateEngine[],
): string {
  return (
    engines.find((engine) => engine.overlay !== undefined && contains(publicConfig, engine.overlay))
      ?.id ?? ''
  );
}

/** The row's public config after choosing an engine: the engine's overlay merged in. An unknown engine changes nothing. */
export function applyEngine(
  publicConfig: Json,
  engines: readonly ResearchProviderTemplateEngine[],
  engineId: string,
): Json {
  const overlay = engines.find((engine) => engine.id === engineId)?.overlay;
  return overlay === undefined ? publicConfig : mergeConfig(publicConfig, overlay);
}

/** The mapping of a row as editable text; empty when the row has none (the old coded providers). */
export function mappingText(publicConfig: Json): string {
  return isObject(publicConfig['mapping']) ? JSON.stringify(publicConfig['mapping'], null, 2) : '';
}

/** Parsed mapping text: `undefined` when the text is empty, `null` when it is not a JSON object. */
export function parseMappingText(text: string): Json | null | undefined {
  if (text.trim().length === 0) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One call's price as dollars with enough digits to read a fraction of a cent; a dash when the platform price applies. */
export function formatCallCost(micro: number | null | undefined): string {
  if (micro === null || micro === undefined) {
    return '—';
  }
  return `$${Number((micro / MICRO_USD_PER_USD).toFixed(6)).toString()}`;
}

/** Chat and Deep research, or Deep research only. */
export function providerIsDeepOnly(provider: SanitizedResearchProvider): boolean {
  return provider.deepResearchOnly === true;
}

/** The vendors that have rows, each with how many of its rows hold a key. Rows without a vendor are not counted. */
export function vendorKeyStates(
  providers: readonly SanitizedResearchProvider[],
): ResearchVendorKeyState[] {
  const byVendor = new Map<string, ResearchVendorKeyState>();
  for (const provider of providers) {
    if (typeof provider.vendor !== 'string' || provider.vendor.length === 0) {
      continue;
    }
    const state = byVendor.get(provider.vendor) ?? { vendor: provider.vendor, stored: 0, total: 0 };
    state.total += 1;
    state.stored += provider.hasSecret ? 1 : 0;
    byVendor.set(provider.vendor, state);
  }
  return [...byVendor.values()].sort((a, b) => a.vendor.localeCompare(b.vendor));
}

/** The template a row was made from, when the list holds it. */
export function templateOf(
  provider: SanitizedResearchProvider,
  templates: readonly ResearchProviderTemplate[],
): ResearchProviderTemplate | undefined {
  return provider.templateId === null || provider.templateId === undefined
    ? undefined
    : templates.find((template) => template.id === provider.templateId);
}

/** The rows of one vendor; '' keeps all, and NO_VENDOR keeps the rows made without one. */
export const NO_VENDOR_FILTER = '__none__'; // invariant(ui): a filter value no vendor slug can equal
export function filterByVendor(
  providers: readonly SanitizedResearchProvider[],
  vendor: string,
): SanitizedResearchProvider[] {
  if (vendor === '') {
    return [...providers];
  }
  return providers.filter((provider) =>
    vendor === NO_VENDOR_FILTER ? !provider.vendor : provider.vendor === vendor,
  );
}

/** A vendor as an admin reads it: the product name as written, or the translated word for `custom`. */
export function researchVendorName(slug: string, t: TranslateFunction): string {
  if (slug === 'custom') {
    return t('researchProviderTemplates.vendorCustom');
  }
  return RESEARCH_VENDOR_DISPLAY_NAMES[slug] ?? `${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
}

/** A provider kind as an admin reads it (a product name, or a translated word), never the upper-case code. */
export function researchProviderKindName(kind: string, t: TranslateFunction): string {
  const brand = RESEARCH_PROVIDER_KIND_BRANDS[kind];
  if (brand !== undefined) {
    return brand;
  }
  const key = RESEARCH_PROVIDER_KIND_TEXT_KEYS[kind];
  return key === undefined ? researchProviderKindLabel(kind, []) : t(key);
}

/** A provider status as an admin reads it, never the upper-case code. */
export function researchProviderStatusName(status: string, t: TranslateFunction): string {
  const key = RESEARCH_PROVIDER_STATUS_TEXT_KEYS[status];
  return key === undefined ? status : t(key);
}
