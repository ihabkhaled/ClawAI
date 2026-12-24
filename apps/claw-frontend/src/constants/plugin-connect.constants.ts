import { PluginConnectReason } from '@/enums/plugin-connect-reason.enum';
import type { PluginConnectRequestView } from '@/types/plugin-connect.types';

export const PLUGIN_CONNECT_REQUESTS_PATH = '/plugins/connect-requests';
export const PLUGIN_CONNECTIONS_PATH = '/plugins/connections';
export const PLUGIN_OAUTH_APPS_PATH = '/plugins/admin/oauth-apps';
export const PLUGIN_PUBLISH_READY_PATH = '/plugins/admin/curated/publish-ready';

/**
 * How often the browser asks about an open card, for how long, and how long a finished card or the
 * "connected" tab stays are admin settings (connections.poll*, lingerMs, closeDelayMs): the server
 * hands them over on this route, and nothing polls until it has.
 */
export const PLUGIN_CONNECT_TIMING_PATH = `${PLUGIN_CONNECT_REQUESTS_PATH}/timing`;

// invariant(unit): the card counts whole seconds down, so its clock ticks once a second.
export const PLUGIN_CONNECT_TICK_MS = 1_000;

/**
 * This client can draw the connect and approval cards, so every chat send tells the server it may
 * pause for one (`platformCards`). A client that cannot (the coding agent, an old tab) never sends
 * it, and the server answers at once with a notice instead of waiting up to ten minutes.
 */
export const PLATFORM_CARDS_SUPPORTED = true;

/** Same-origin channel the landing page uses to tell the page that opened the sign-in. */
export const PLUGIN_CONNECTED_CHANNEL = 'clawai-plugin-connected';

/** The query the sign-in lands on `/plugins/connected` with. */
export const PLUGIN_CONNECTED_PARAM_SLUG = 'slug';
export const PLUGIN_CONNECTED_PARAM_OK = 'connected';

/** The sentence under the card's title, by the reason code the server sends. Unknown codes use the general one. */
export const PLUGIN_CONNECT_REASON_KEYS: Readonly<Record<PluginConnectReason, string>> = {
  [PluginConnectReason.NeedsAccount]: 'pluginConnect.reason.needsAccount',
  [PluginConnectReason.NeedsInstall]: 'pluginConnect.reason.needsAccount',
};
export const PLUGIN_CONNECT_REASON_FALLBACK_KEY = 'pluginConnect.reason.general';

/** Seconds the card counts down from, shown as m:ss. */
export const SECONDS_PER_MINUTE = 60;

/** One shared empty list, so a query with no data yet does not hand every render a new array. */
export const PLUGIN_CONNECT_NO_REQUESTS: readonly PluginConnectRequestView[] = [];

/** A catalogue slug as plugin-service writes it. Anything else in the address is ignored. */
export const PLUGIN_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Server error codes the platform start flow reads. */
export const PLUGIN_ALREADY_INSTALLED_CODE = 'PLUGIN_ALREADY_INSTALLED';
export const PLUGIN_OAUTH_NOT_SUPPORTED_CODE = 'PLUGIN_OAUTH_NOT_SUPPORTED';
