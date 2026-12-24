import { OAUTH_DEFAULT_SCOPE_SEPARATOR } from '../constants/oauth.constants';
import { type OAuthClientConfig } from '../types/oauth.types';

/**
 * The provider's sign-in page address. The admin's extra parameters go first so that none of them can
 * replace a parameter the sign-in itself sets (the schema also refuses those names).
 */
export function buildAuthorizeUrl(
  config: OAuthClientConfig,
  parts: { redirectUri: string; state: string; challenge: string },
): string {
  const url = new URL(config.authorizeUrl);
  for (const [key, value] of Object.entries(config.extraAuthorizeParams ?? {})) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', parts.redirectUri);
  url.searchParams.set('state', parts.state);
  if (config.usePkce !== false) {
    url.searchParams.set('code_challenge', parts.challenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  if (config.resource !== undefined) url.searchParams.set('resource', config.resource);
  if (config.scopes.length > 0) {
    url.searchParams.set(
      'scope',
      config.scopes.join(config.scopeSeparator ?? OAUTH_DEFAULT_SCOPE_SEPARATOR),
    );
  }
  return url.href;
}
