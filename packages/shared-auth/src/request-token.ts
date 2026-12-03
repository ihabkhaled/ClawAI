import { BEARER_PREFIX } from './password-change.constants';
import { type TokenCarrier } from './request-token.types';

/**
 * The user token a service's AuthGuard would accept, picked the same way it picks it: a well formed
 * `Bearer` header first, else `?token=` (file, image and file-generation accept it, because an
 * `<img>` or an EventSource cannot set a header). Reading the header only let `?token=` skip both
 * the revocation and the password-change check.
 */
export function readUserToken(request: TokenCarrier): string | undefined {
  const parts = request.headers?.authorization?.split(' ') ?? [];
  const [scheme, token] = parts;
  if (parts.length === 2 && scheme === BEARER_PREFIX && token) {
    return token;
  }
  const queryToken = request.query?.['token'];
  return typeof queryToken === 'string' && queryToken.length > 0 ? queryToken : undefined;
}
