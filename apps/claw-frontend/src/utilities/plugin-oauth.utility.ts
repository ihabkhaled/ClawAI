import {
  PLUGIN_OAUTH_CALLBACK_PATH,
  PLUGIN_OAUTH_PARAM_CONNECTED,
  PLUGIN_OAUTH_PARAM_REASON,
  PLUGIN_OAUTH_PARAM_SERVER,
  PLUGIN_OAUTH_REASON_KEYS,
} from '@/constants/plugin-oauth.constants';
import { PluginOAuthReturnReason } from '@/enums/plugin-oauth-return-reason.enum';
import type { PluginOAuthNotice, PluginOAuthReturn } from '@/types/plugin-oauth.types';
import type { PluginsTranslate } from '@/types/plugins.types';

/** Null when the address carries no sign-in result. An unknown reason reads as a plain failure. */
export function parseOAuthReturn(params: Pick<URLSearchParams, 'get'>): PluginOAuthReturn | null {
  const connected = params.get(PLUGIN_OAUTH_PARAM_CONNECTED);
  if (connected !== '1' && connected !== '0') {
    return null;
  }
  const reason = params.get(PLUGIN_OAUTH_PARAM_REASON);
  return {
    connected: connected === '1',
    reason:
      connected === '1'
        ? null
        : (Object.values(PluginOAuthReturnReason).find((value) => value === reason) ??
          PluginOAuthReturnReason.Failed),
    serverId: params.get(PLUGIN_OAUTH_PARAM_SERVER),
  };
}

/** The same address without the sign-in result, so a reload or a shared link does not repeat it. */
export function withoutOAuthReturn(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(PLUGIN_OAUTH_PARAM_CONNECTED);
  params.delete(PLUGIN_OAUTH_PARAM_REASON);
  params.delete(PLUGIN_OAUTH_PARAM_SERVER);
  const rest = params.toString();
  return rest === '' ? pathname : `${pathname}?${rest}`;
}

/** What the user registers with the provider. Always https: plugin-service never sends another. */
export function oauthRedirectUri(host: string): string {
  return `https://${host}${PLUGIN_OAUTH_CALLBACK_PATH}`;
}

/** Scopes as typed: separated by spaces or commas, empty parts and repeats dropped. */
export function parseOAuthScopes(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).filter((scope) => scope !== ''))];
}

/** The words for one sign-in result. A server still needs its tools approved, so it says so. */
export function oauthNotice(
  result: PluginOAuthReturn,
  serverName: string | undefined,
  t: PluginsTranslate,
): PluginOAuthNotice {
  if (!result.connected) {
    return {
      connected: false,
      title: t('pluginsOAuth.result.failedTitle'),
      description: t(PLUGIN_OAUTH_REASON_KEYS[result.reason ?? PluginOAuthReturnReason.Failed]),
    };
  }
  return {
    connected: true,
    title:
      serverName === undefined
        ? t('pluginsOAuth.result.connectedTitle')
        : t('pluginsOAuth.result.connectedNamedTitle', { value: serverName }),
    description: t(
      result.serverId === null
        ? 'pluginsOAuth.result.connected'
        : 'pluginsOAuth.result.connectedServer',
    ),
  };
}
