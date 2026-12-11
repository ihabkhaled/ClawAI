import { EventPattern } from '@claw/shared-types';

import type { PluginAuditRoute, PluginAuditTarget } from '../types/plugin-audit.types';

const INSTALL: PluginAuditTarget = { idKey: 'installId', entityType: 'plugin_install' };
const SERVER: PluginAuditTarget = { idKey: 'serverId', entityType: 'mcp_server' };

/**
 * One route per plugin-service event. The row's action is the event name. `detailKeys` are the only
 * fields copied into `details`: ids, names, codes and counts, never arguments, results or secrets.
 */
export const PLUGIN_AUDIT_ROUTES: readonly PluginAuditRoute[] = [
  {
    pattern: EventPattern.PLUGIN_INSTALLED,
    targets: [INSTALL],
    detailKeys: ['eventId', 'occurredAt', 'pluginSlug', 'version'],
  },
  {
    pattern: EventPattern.PLUGIN_UNINSTALLED,
    targets: [INSTALL],
    detailKeys: ['eventId', 'occurredAt', 'pluginSlug'],
  },
  {
    pattern: EventPattern.PLUGIN_INVOKED,
    targets: [SERVER, INSTALL],
    detailKeys: [
      'eventId',
      'occurredAt',
      'callId',
      'pluginSlug',
      'toolName',
      'surface',
      'status',
      'riskLevel',
      'consentDecision',
      'tainted',
      'errorCode',
      'durationMs',
    ],
  },
  {
    pattern: EventPattern.PLUGIN_SERVER_REGISTERED,
    targets: [SERVER],
    detailKeys: ['eventId', 'occurredAt', 'urlHost', 'authKind', 'status', 'toolCount'],
  },
  {
    pattern: EventPattern.PLUGIN_SERVER_NEEDS_REVIEW,
    targets: [SERVER],
    detailKeys: ['eventId', 'occurredAt', 'urlHost', 'toolsHash'],
  },
];

/** The `status` of a `plugin.invoked` event whose call went through. */
export const PLUGIN_INVOKED_OK_STATUS = 'OK';

/** No field of these events is long; anything longer is not one of ours and is cut. */
export const PLUGIN_AUDIT_TEXT_MAX = 256;
