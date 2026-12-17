import { isPublicUrlHost } from '@claw/shared-utilities';

import {
  type GenericHttpMapping,
  genericHttpMappingSchema,
} from '../schemas/generic-http-mapping.schema';
import { findSecretShapedEntry } from './generic-http-secret-shape.utility';

/** The mapping inside a row's public config, or null when it is missing or not valid. */
export function parseGenericMapping(publicConfig: unknown): GenericHttpMapping | null {
  if (typeof publicConfig !== 'object' || publicConfig === null) {
    return null;
  }
  const mapping = Object.hasOwn(publicConfig, 'mapping')
    ? (publicConfig as Record<string, unknown>)['mapping']
    : undefined;
  const parsed = genericHttpMappingSchema.safeParse(mapping);
  return parsed.success ? parsed.data : null;
}

/** Why a base URL cannot be a custom provider's, as a fixed sentence, or null when it can. */
export function genericBaseUrlError(baseUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'The base URL must be an absolute https address.';
  }
  if (url.protocol !== 'https:') {
    return 'The base URL must start with https://.';
  }
  if (url.username !== '' || url.password !== '') {
    return 'The base URL must not contain a user name or password.';
  }
  if (url.search !== '' || url.hash !== '') {
    return 'The base URL must not contain a query or a fragment.';
  }
  return isPublicUrlHost(url.hostname) ? null : 'The base URL must name a public host.';
}

/** The sentence an admin sees when a public config holds something that looks like a key. */
export function secretShapedMessage(path: string): string {
  return `${path} looks like a secret. Enter the key in the API key field, never in the provider config.`;
}

/**
 * Why a provider's config cannot be saved, as a fixed sentence (it names a path, never a value), or null.
 * A secret-shaped value is refused for every kind; a GENERIC_HTTP row also needs a valid mapping and a
 * public https base URL.
 */
export function genericProviderConfigError(
  isGeneric: boolean,
  baseUrl: string | undefined,
  publicConfig: unknown,
): string | null {
  const secret = findSecretShapedEntry(publicConfig);
  if (typeof secret === 'string') {
    return secretShapedMessage(secret);
  }
  if (!isGeneric) {
    return null;
  }
  if (baseUrl !== undefined) {
    const urlError = genericBaseUrlError(baseUrl);
    if (urlError !== null) {
      return urlError;
    }
  }
  return publicConfig === undefined || parseGenericMapping(publicConfig) !== null
    ? null
    : 'The mapping is not valid. Check the request, auth, response, paging and errors blocks.';
}
