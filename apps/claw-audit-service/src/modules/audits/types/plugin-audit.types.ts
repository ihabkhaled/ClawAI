import type { EventPattern } from '@claw/shared-types';

/** A `plugin.*` event off the bus. Read as untrusted input. */
export type PluginAuditPayload = Record<string, unknown>;

/** A payload field that can name what the row is about, and the entity type it then has. */
export type PluginAuditTarget = {
  idKey: 'installId' | 'serverId';
  entityType: string;
};

export type PluginAuditRoute = {
  pattern: EventPattern;
  /** Tried in order; the first one present in the payload names the row. */
  targets: readonly PluginAuditTarget[];
  detailKeys: readonly string[];
};
