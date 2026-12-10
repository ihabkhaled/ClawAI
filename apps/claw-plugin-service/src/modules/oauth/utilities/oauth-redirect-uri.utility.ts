import { AppConfig } from '../../../app/config/app.config';
import { OAUTH_CALLBACK_PATH } from '../constants/oauth.constants';

/** The one redirect URI to register with a provider. Built from our own host name, never a request header. */
export function oauthRedirectUri(): string {
  return `https://${AppConfig.get().CLAW_HOSTNAME}${OAUTH_CALLBACK_PATH}`;
}
