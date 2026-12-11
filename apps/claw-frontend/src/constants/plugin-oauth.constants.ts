import { PluginOAuthReturnReason } from '@/enums/plugin-oauth-return-reason.enum';

/** The one redirect address plugin-service sends to every provider; the host is the install's own. */
export const PLUGIN_OAUTH_CALLBACK_PATH = '/api/v1/plugins/oauth/callback';

/** The query plugin-service adds when it sends the browser back. Removed once it has been read. */
export const PLUGIN_OAUTH_PARAM_CONNECTED = 'connected';
export const PLUGIN_OAUTH_PARAM_REASON = 'reason';
export const PLUGIN_OAUTH_PARAM_SERVER = 'server';

export const PLUGIN_OAUTH_REASON_KEYS: Readonly<Record<PluginOAuthReturnReason, string>> = {
  [PluginOAuthReturnReason.Expired]: 'pluginsOAuth.result.expired',
  [PluginOAuthReturnReason.Denied]: 'pluginsOAuth.result.denied',
  [PluginOAuthReturnReason.Failed]: 'pluginsOAuth.result.failed',
};

/** Raised in the browser when the address to open is not https. Never sent by the server. */
export const PLUGIN_OAUTH_UNSAFE_URL_CODE = 'PLUGIN_OAUTH_UNSAFE_URL';

/** The bounds plugin-service applies to a client the user registers; the server checks them again. */
export const PLUGIN_OAUTH_URL_MAX_LENGTH = 2048;
export const PLUGIN_OAUTH_CLIENT_ID_MAX_LENGTH = 256;
export const PLUGIN_OAUTH_SCOPES_MAX_LENGTH = 1024;
