/**
 * The `plugin.*` events (plugin-service -> audit-service). Each carries ids, names, codes and
 * counts only: never tool arguments, results, a URL with a path or query, or anything from a
 * credential. `eventId` correlates a delivery; consumers must tolerate redelivery.
 */
export interface PluginEventBase {
  eventId: string;
  occurredAt: string;
  userId: string;
}

/** `plugin.installed`. */
export interface PluginInstalledPayload extends PluginEventBase {
  installId: string;
  pluginSlug: string;
  version: string;
}

/** `plugin.uninstalled`. */
export interface PluginUninstalledPayload extends PluginEventBase {
  installId: string;
  pluginSlug: string;
}

/** `plugin.invoked`: once per invocation audit row. `installId` or `serverId` names the target. */
export interface PluginInvokedPayload extends PluginEventBase {
  callId: string;
  installId: string | null;
  serverId: string | null;
  pluginSlug: string;
  toolName: string;
  surface: string;
  status: string;
  riskLevel: string;
  consentDecision: string;
  tainted: boolean;
  errorCode: string | null;
  durationMs: number;
}

/** `plugin.server.registered`: a user added their own MCP server. */
export interface PluginServerRegisteredPayload extends PluginEventBase {
  serverId: string;
  urlHost: string;
  authKind: string;
  status: string;
  toolCount: number;
}

/** `plugin.server.needs_review`: the server's tool list changed and calls are blocked. */
export interface PluginServerNeedsReviewPayload extends PluginEventBase {
  serverId: string;
  urlHost: string;
  toolsHash: string;
}
