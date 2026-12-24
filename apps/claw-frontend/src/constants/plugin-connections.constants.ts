import { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';

export const PLUGIN_CONNECTIONS_SEARCH_PARAM = 'q';
export const PLUGIN_CONNECTIONS_CATEGORY_PARAM = 'category';
export const PLUGIN_CONNECTIONS_SHOW_PARAM = 'show';
export const PLUGIN_CONNECTIONS_SEARCH_MAX_LENGTH = 80;

/** Every category the connections catalog (plugin-service platform seeds) sends. Each has a label in every language. */
export const PLUGIN_CONNECTION_CATEGORIES = [
  'ai-ml',
  'ci-cd',
  'cloud',
  'code-hosting',
  'communication',
  'data-analytics',
  'database',
  'design',
  'developer-tools',
  'diagrams',
  'documents',
  'observability',
  'payments-crm',
  'project-management',
  'security',
  'testing',
] as const;

export type PluginConnectionCategory = (typeof PLUGIN_CONNECTION_CATEGORIES)[number];

export const PLUGIN_CONNECTIONS_SKELETON_KEYS: readonly string[] = Array.from(
  { length: 6 },
  (_, index) => `plugin-connections-skeleton-${index}`,
);

/**
 * The two switches on a connected platform: every tool of one risk at once. Destructive tools
 * have no switch: they always ask, whatever was granted.
 */
export const PLUGIN_CONNECTION_BULK_RISKS: readonly PluginRiskLevel[] = [
  PluginRiskLevel.Read,
  PluginRiskLevel.Write,
];

export const PLUGIN_CONNECTION_BULK_LABEL_KEYS: Readonly<Partial<Record<PluginRiskLevel, string>>> =
  {
    [PluginRiskLevel.Read]: 'pluginConnect.connections.allReads',
    [PluginRiskLevel.Write]: 'pluginConnect.connections.allChanges',
  };

/** Translation keys per server error code of the connections API. */
export const PLUGIN_CONNECTION_ERROR_KEYS: Readonly<Record<string, string>> = {
  PLUGIN_NOT_FOUND: 'pluginConnect.connections.errors.notFound',
  PLUGIN_CONNECTION_NOT_FOUND: 'pluginConnect.connections.errors.notFound',
  PLUGIN_OAUTH_NOT_CONFIGURED: 'pluginConnect.connections.errors.needsAdminSetup',
  SCOPE_NOT_ALLOWED: 'pluginConnect.connections.errors.scopeNotAllowed',
  PLUGIN_PLAN_DISABLED: 'pluginsStatus.errors.planDisabled',
  PLUGIN_INSTALL_LIMIT: 'pluginsInstall.errors.limit',
};
export const PLUGIN_CONNECTION_ERROR_FALLBACK_KEY = 'pluginConnect.connections.errors.generic';

export const PLUGIN_PERMISSION_LABEL_KEYS: Readonly<Record<PluginToolPermission, string>> = {
  [PluginToolPermission.Ask]: 'pluginConnect.connections.permission.ask',
  [PluginToolPermission.Always]: 'pluginConnect.connections.permission.always',
  [PluginToolPermission.Never]: 'pluginConnect.connections.permission.never',
};

export const PLUGIN_PERMISSIONS_ALL: readonly PluginToolPermission[] = [
  PluginToolPermission.Ask,
  PluginToolPermission.Always,
  PluginToolPermission.Never,
];

/** A destructive tool is never offered "always": deleting asks every time, and the server refuses a stored grant for it. */
export const PLUGIN_PERMISSIONS_DESTRUCTIVE: readonly PluginToolPermission[] = [
  PluginToolPermission.Ask,
  PluginToolPermission.Never,
];

/** Where an admin sets the platform apps up: the third tab of the plugin console. */
export const ADMIN_PLUGINS_OAUTH_APPS_ROUTE = '/admin/plugins?tab=oauth-apps';

/** Bounds the form checks before it sends; plugin-service checks them again. */
export const PLUGIN_OAUTH_APP_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const PLUGIN_OAUTH_APP_CLIENT_ID_MAX_LENGTH = 512;
export const PLUGIN_OAUTH_APP_SECRET_MAX_LENGTH = 4096;
export const PLUGIN_OAUTH_APP_PARAM_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
export const PLUGIN_OAUTH_APP_PARAM_VALUE_MAX_LENGTH = 256;
// invariant(wire): mirrors the most extra authorize parameters the OAuth apps route accepts; the server refuses more.
export const PLUGIN_OAUTH_APP_MAX_PARAMS = 16;
// invariant(wire): mirrors the most platforms one OAuth app may be bound to; the server refuses more.
export const PLUGIN_OAUTH_APP_MAX_SLUGS = 64;

/** Translation keys per server error code of the OAuth apps API. */
export const PLUGIN_OAUTH_APP_ERROR_KEYS: Readonly<Record<string, string>> = {
  PLUGIN_OAUTH_APP_NOT_FOUND: 'pluginConnect.admin.errors.notFound',
  PLUGIN_OAUTH_APP_SLUG_TAKEN: 'pluginConnect.admin.errors.slugTaken',
  PLUGIN_OAUTH_APP_SECRET_REQUIRED: 'pluginConnect.admin.errors.secretRequired',
  PLUGIN_OAUTH_APP_URL_BLOCKED: 'pluginConnect.admin.errors.urlBlocked',
};
export const PLUGIN_OAUTH_APP_ERROR_FALLBACK_KEY = 'pluginConnect.admin.errors.generic';

export const PLUGIN_OAUTH_TOKEN_METHOD_LABEL_KEYS: Readonly<
  Record<PluginOAuthTokenAuthMethod, string>
> = {
  [PluginOAuthTokenAuthMethod.ClientSecretPost]: 'pluginConnect.admin.method.post',
  [PluginOAuthTokenAuthMethod.ClientSecretBasic]: 'pluginConnect.admin.method.basic',
  [PluginOAuthTokenAuthMethod.None]: 'pluginConnect.admin.method.none',
};
