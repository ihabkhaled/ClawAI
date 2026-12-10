import type { PluginEventPattern } from '../../../common/enums/plugin-event-pattern.enum';

/**
 * What each event carries: ids, names, codes and counts. Never arguments, results, URLs with a
 * query, or anything from a credential.
 */
export type PluginEventPayloads = {
  [PluginEventPattern.INSTALLED]: {
    userId: string;
    installId: string;
    pluginSlug: string;
    version: string;
  };
  [PluginEventPattern.UNINSTALLED]: { userId: string; installId: string; pluginSlug: string };
  [PluginEventPattern.INVOKED]: {
    userId: string;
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
  };
  [PluginEventPattern.SERVER_REGISTERED]: {
    userId: string;
    serverId: string;
    urlHost: string;
    authKind: string;
    status: string;
    toolCount: number;
  };
  [PluginEventPattern.SERVER_NEEDS_REVIEW]: {
    userId: string;
    serverId: string;
    urlHost: string;
    toolsHash: string;
  };
};
