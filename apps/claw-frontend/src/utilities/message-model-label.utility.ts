import {
  INTERNAL_PROVIDER_EXPORT_LABELS,
  INTERNAL_PROVIDER_LABEL_KEYS,
} from '@/constants/internal-provider.constants';
import { InternalProvider } from '@/enums/internal-provider.enum';
import type { TranslateFunction } from '@/types/i18n.types';

const INTERNAL_PROVIDERS: ReadonlySet<string> = new Set(Object.values(InternalProvider));

function isNamed(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** True for a name the platform wrote on its own reply, not a company or a model. */
export function isInternalProvider(
  provider: string | null | undefined,
): provider is InternalProvider {
  return isNamed(provider) && INTERNAL_PROVIDERS.has(provider);
}

/** The reader's word for an internal provider ("File tools"), in the page's language. */
export function internalProviderLabel(provider: InternalProvider, t: TranslateFunction): string {
  return t(INTERNAL_PROVIDER_LABEL_KEYS[provider]);
}

function joinNames(
  provider: string | null | undefined,
  model: string | null | undefined,
): string | null {
  const names = [provider, model].filter(isNamed);
  return names.length === 0 ? null : names.join(' / ');
}

/**
 * What the badge under an answer says: a real provider and model keep their names, a platform-written
 * reply says "File tools", and a reply that names nothing gets no badge (null).
 */
export function describeAnsweringModel(
  provider: string | null | undefined,
  model: string | null | undefined,
  t: TranslateFunction,
): string | null {
  return isInternalProvider(provider)
    ? internalProviderLabel(provider, t)
    : joinNames(provider, model);
}

/** The same for an exported file: the English word, whatever the page language is. */
export function describeExportedModel(
  provider: string | null | undefined,
  model: string | null | undefined,
): string | null {
  return isInternalProvider(provider)
    ? INTERNAL_PROVIDER_EXPORT_LABELS[provider]
    : joinNames(provider, model);
}
