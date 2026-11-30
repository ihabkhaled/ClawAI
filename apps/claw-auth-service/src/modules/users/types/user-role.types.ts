import { type Prisma, type User } from '../../../generated/prisma';
import { type UserRole } from '../../../common/enums';
import { type SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { type RbacAuditRoleRef } from '../../roles/types/rbac-audit.types';
import { type RoleRowWithPermissions } from '../../roles/types/roles.types';
import { type UpdateUserData } from './users.types';

/** What an administrator picked: a built-in role by its enum value, or any role by its id. */
export type RoleSelection =
  { role: UserRole; roleId?: undefined } | { roleId: string; role?: undefined };

/** Both role columns as they are (or will be), plus the permissions that pair grants. */
export type AssignedRole = RbacAuditRoleRef & {
  role: UserRole;
  permissions: string[];
};

/** What a role write is judged on, read under the role locks. */
export type RoleDecisionFacts = {
  /** Null for a new account. */
  before: AssignedRole | null;
  /** The row the selection names, or null when there is none. */
  target: RoleRowWithPermissions | null;
};

/** The service's verdict: the pair to write, or a refusal by throwing (nothing is then written). */
export type RoleDecision = (facts: RoleDecisionFacts) => Promise<AssignedRole>;

export type RoleChangeInput = {
  userId: string;
  actorUserId: string;
  selection: RoleSelection;
  /** Other columns the same request changes, written in the same statement. */
  profile: Omit<UpdateUserData, 'role'>;
  /** Why the sessions are closed when the role changes. */
  reason: SessionTerminationReason;
  decide: RoleDecision;
};

export type RoleChangeOutcome = {
  user: User;
  before: AssignedRole;
  after: AssignedRole;
  changed: boolean;
  /** Sessions closed in the same transaction; the caller publishes them after commit. */
  revokedSessionIds: string[];
};

export type RoleCreateInput = {
  data: Omit<Prisma.UserUncheckedCreateInput, 'role' | 'roleId'>;
  selection: RoleSelection;
  decide: RoleDecision;
};

export type RoleCreateOutcome = {
  user: User;
  after: AssignedRole;
};
