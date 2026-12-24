import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';

export const CONNECT_CACHE_CONTROL = 'private, no-store';

/** The internal wait is a bounded long poll over the database: replica-safe, never open-ended. */
// invariant(security): a wait never holds a connection longer than this, whatever the caller asks.
export const CONNECT_WAIT_MAX_MS = 20_000;

// invariant(security): the most open cards one user's list shows, whatever the admin settings say.
export const CONNECT_LIST_LIMIT = 20;
// invariant(security): the ceiling of connections.maxCandidates; chat-service accepts no more than this from one answer.
export const CONNECT_CANDIDATES_HARD_MAX = 200;
// invariant(wire): the longest conversation, message or user id the routes accept; the ids are short uuids or ObjectIds.
export const CONNECT_ID_MAX = 100;
export const CONNECT_SUMMARY_MAX_CHARS = 140;
export const CONNECT_NAME_MAX_CHARS = 60;

export const CONNECT_PENDING_KEY_PREFIX = 'connect';
export const CONNECT_LOCALE = 'en';

// invariant(wire): the columns read from a catalog entry; a fixed projection, never a tunable.
export const CONNECT_ENTRY_SELECT = {
  id: true,
  slug: true,
  category: true,
  iconKey: true,
  translations: true,
  allowedPlanSlugs: true,
  currentVersionId: true,
  versions: { select: { id: true, manifest: true } },
} as const;

// invariant(wire): the admin settings this module reads.
export const CONNECT_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.CONNECTIONS_AUTO_SUGGEST,
  PluginSettingKey.CONNECTIONS_REQUEST_TTL_MINUTES,
  PluginSettingKey.CONNECTIONS_MAX_PLATFORMS_PER_TURN,
  PluginSettingKey.CONNECTIONS_MAX_CANDIDATES,
  PluginSettingKey.CONNECTIONS_WAIT_POLL_MS,
  PluginSettingKey.CONNECTIONS_CATALOG_CACHE_MS,
  PluginSettingKey.CONNECTIONS_POLL_FAST_MS,
  PluginSettingKey.CONNECTIONS_POLL_SLOW_MS,
  PluginSettingKey.CONNECTIONS_POLL_FAST_WINDOW_MS,
  PluginSettingKey.CONNECTIONS_POLL_MAX_MS,
  PluginSettingKey.CONNECTIONS_LINGER_MS,
  PluginSettingKey.CONNECTIONS_CLOSE_DELAY_MS,
];

// invariant(wire): milliseconds in a minute; the setting is stored in minutes.
export const CONNECT_MS_PER_MINUTE = 60_000;

// invariant(wire): the tool listing after a sign-in may hold the provider's redirect for at most this long; a slower platform is listed on the first turn instead.
export const CONNECT_LISTING_TIMEOUT_MS = 8_000;
