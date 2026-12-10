import { OAUTH_CALLBACK_PATH } from '../constants/oauth.constants';
import { type LoggedRequest } from '../types/oauth.types';

/** The request log line of the OAuth callback must not carry the authorization code or the state. */
export function scrubRequestLog<T extends LoggedRequest>(request: T): T {
  return request.url?.startsWith(OAUTH_CALLBACK_PATH) === true
    ? { ...request, url: OAUTH_CALLBACK_PATH, query: {} }
    : request;
}
