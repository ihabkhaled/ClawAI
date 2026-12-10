import { type OAuthClientConfig } from '../types/oauth.types';

export function buildAuthorizeUrl(
  config: OAuthClientConfig,
  parts: { redirectUri: string; state: string; challenge: string },
): string {
  const url = new URL(config.authorizeUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', parts.redirectUri);
  url.searchParams.set('state', parts.state);
  url.searchParams.set('code_challenge', parts.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (config.scopes.length > 0) url.searchParams.set('scope', config.scopes.join(' '));
  return url.href;
}
