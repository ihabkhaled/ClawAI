import { OAuthTokenAuthMethod } from '../../../common/enums/oauth-token-auth-method.enum';
import { type OAuthClientConfig, type TokenRequestParts } from '../types/oauth.types';

/** RFC 6749 section 2.3.1: the id and secret are form-encoded first, then base64 of "id:secret". */
function basicHeader(clientId: string, clientSecret: string): string {
  const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
  return `Basic ${Buffer.from(pair, 'utf8').toString('base64')}`;
}

/**
 * The body and headers of one token request. The client proves itself the way the provider wants:
 * in the form (`client_secret_post`), in an Authorization header (`client_secret_basic`) or only by
 * its id (a public client). A secret that is missing for a method that needs one sends the id alone,
 * and the provider then refuses; nothing here ever puts the secret anywhere but the request.
 */
export function buildTokenRequest(
  config: OAuthClientConfig,
  form: Record<string, string>,
): TokenRequestParts {
  const method = config.tokenAuthMethod ?? OAuthTokenAuthMethod.NONE;
  const secret = config.clientSecret ?? null;
  const fields = { ...form };
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
    accept: 'application/json',
  };
  if (config.resource !== undefined) fields['resource'] = config.resource;
  if (method === OAuthTokenAuthMethod.CLIENT_SECRET_BASIC && secret !== null) {
    headers['authorization'] = basicHeader(config.clientId, secret);
    delete fields['client_id'];
  } else {
    fields['client_id'] = config.clientId;
    if (method === OAuthTokenAuthMethod.CLIENT_SECRET_POST && secret !== null) {
      fields['client_secret'] = secret;
    }
  }
  return { body: new URLSearchParams(fields).toString(), headers };
}
