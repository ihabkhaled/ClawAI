import { type RbacAuditChange } from '../enums/rbac-audit-change.enum';

/** One side of a role assignment: ids and slugs only, never an email or a name. */
export type RbacAuditRoleRef = {
  role: string;
  roleId: string | null;
  roleSlug: string | null;
};

export type RoleAssignmentAuditInput = {
  actorUserId: string;
  targetUserId: string;
  change: RbacAuditChange;
  /** Null when the account is being created. */
  before: RbacAuditRoleRef | null;
  after: RbacAuditRoleRef;
};

export type RolePermissionsAuditInput = {
  actorUserId: string;
  roleId: string;
  roleSlug: string;
  change: RbacAuditChange;
  before: readonly string[];
  after: readonly string[];
  affectedUserCount: number;
};
