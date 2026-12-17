import { safeProviderValidationError } from '../../../common/utilities/stored-failure-text.utility';
import { providerNeedsKey } from './provider-askable.utility';
import type { SearchProvider } from '../../../generated/prisma';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';

export function sanitizeProvider(provider: SearchProvider): SanitizedSearchProvider {
  const { encryptedSecret, secretVersion, ...rest } = provider;
  return {
    ...rest,
    validationError: safeProviderValidationError(rest.validationError),
    hasSecret: encryptedSecret !== null,
    needsKey: encryptedSecret === null && providerNeedsKey(rest),
    secretVersion,
  };
}

export function sanitizeProviders(providers: SearchProvider[]): SanitizedSearchProvider[] {
  return providers.map((p) => sanitizeProvider(p));
}
