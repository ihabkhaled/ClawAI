import { providerDisplayName } from '@/constants/connector.constants';
import { ROUTER_PROVIDER_ALIASES } from '@/constants/router-models-page.constants';
import type { TranslateFunction } from '@/types/i18n.types';

/**
 * The words for a code the API sent. A code without a key is returned as it came, so a new
 * backend value stays readable and a value like "constructor" never reaches the prototype.
 */
export function codeLabel(
  keys: Readonly<Record<string, string>>,
  code: string,
  t: TranslateFunction,
): string {
  const key = Object.hasOwn(keys, code) ? keys[code] : undefined;
  return key === undefined ? code : t(key);
}

/** A router registry provider as its brand name. */
export function routerProviderName(provider: string): string {
  const alias = Object.hasOwn(ROUTER_PROVIDER_ALIASES, provider)
    ? ROUTER_PROVIDER_ALIASES[provider]
    : undefined;
  return providerDisplayName(alias ?? provider);
}
