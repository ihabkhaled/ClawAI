/** Who changed whose authority (auth-service `rbac.*` events). Read as untrusted input. */
export type RbacAuditPayload = Record<string, unknown> & {
  actorUserId?: unknown;
  targetUserId?: unknown;
  roleId?: unknown;
};

export type RbacAuditRoute = {
  action: string;
  entityType: string;
  entityIdKey: 'targetUserId' | 'roleId';
  detailKeys: readonly string[];
};
