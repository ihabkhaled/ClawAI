import type { PluginConnectStartKind } from '@/enums/plugin-connect-start-kind.enum';
import type { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import type { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import type { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';

import type { PluginsTranslate } from './plugins.types';

/** One tool of a platform and what the user decided about it. */
export type PluginConnectionToolView = {
  name: string;
  title: string;
  risk: PluginRiskLevel;
  permission: PluginToolPermission;
};

/** One connectable platform, as `GET /plugins/connections` returns it. Always the signed-in user's own state. */
export type PluginConnectionView = {
  slug: string;
  name: string;
  iconKey: string;
  category: string;
  connected: boolean;
  accountLabel?: string;
  needsAdminSetup: boolean;
  /** Set when the tools are listed only after sign-in: the list is empty until then. */
  toolsAfterSignIn?: boolean;
  tools: PluginConnectionToolView[];
};

/** Exactly one of `toolName` and `risk` is set. */
export type PluginPermissionBody = {
  toolName?: string;
  risk?: PluginRiskLevel;
  permission: PluginToolPermission;
};

export type PluginPermissionVariables = { slug: string; body: PluginPermissionBody };

/** A category and the platforms in it, for the page's headings. */
export type PluginConnectionGroup = { category: string; items: PluginConnectionView[] };

export type PluginConnectionsFilters = {
  q: string;
  category: string;
  show: PluginConnectionsFilter;
};

export type UsePluginConnectionsPageReturn = {
  t: PluginsTranslate;
  filters: PluginConnectionsFilters;
  searchDraft: string;
  setSearchDraft: (value: string) => void;
  setCategory: (category: string) => void;
  setShow: (show: PluginConnectionsFilter) => void;
  categories: string[];
  groups: PluginConnectionGroup[];
  total: number;
  isAdmin: boolean;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type PluginConnectionCardProps = {
  connection: PluginConnectionView;
  isAdmin: boolean;
  t: PluginsTranslate;
};

export type UsePluginConnectionCardReturn = {
  isConnecting: boolean;
  isDisconnecting: boolean;
  isSettingPermission: boolean;
  errorKey: string | null;
  connect: () => void;
  disconnect: () => void;
  confirmingDisconnect: boolean;
  askDisconnect: () => void;
  cancelDisconnect: () => void;
  setPermission: (body: PluginPermissionBody) => void;
  /** Set while the sign-in tab was blocked or lost: the link that opens it again. */
  signInUrl: string | null;
  /** Set when this platform finishes on its own page (a key to paste, settings to fill). */
  detailHref: string | null;
};

export type PluginPermissionPickerProps = {
  /** Names the tool or the kind of tool the three buttons answer for. */
  label: string;
  value: PluginToolPermission;
  /** Destructive tools are offered Ask and Never only: "always" needs the confirmation the chat card asks. */
  options: readonly PluginToolPermission[];
  disabled: boolean;
  onChange: (permission: PluginToolPermission) => void;
  t: PluginsTranslate;
};

export type PluginConnectionToolsProps = {
  tools: PluginConnectionToolView[];
  disabled: boolean;
  onChange: (body: PluginPermissionBody) => void;
  t: PluginsTranslate;
};

export type PluginConnectionsFilterBarProps = {
  filters: PluginConnectionsFilters;
  categories: string[];
  searchDraft: string;
  onSearch: (value: string) => void;
  onCategory: (category: string) => void;
  onShow: (show: PluginConnectionsFilter) => void;
  t: PluginsTranslate;
};

/** What the landing page tells the page that opened the sign-in. */
export type PluginConnectedMessage = { slug: string; connected: boolean };

export type PluginConnectStart =
  | { kind: PluginConnectStartKind.SignIn; authorizeUrl: string }
  | { kind: PluginConnectStartKind.OpenDetails };

export type PluginConnectedLanding = { slug: string | null; connected: boolean };

export type UsePluginConnectedLandingReturn = {
  t: PluginsTranslate;
  platformName: string | null;
  connected: boolean;
};

export type PluginConnectionToolRowProps = {
  tool: PluginConnectionToolView;
  disabled: boolean;
  onChange: (body: PluginPermissionBody) => void;
  t: PluginsTranslate;
};
