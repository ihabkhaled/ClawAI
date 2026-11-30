import { type Permission } from '@claw/shared-types';
import { type Role } from '../../../generated/prisma';

export type RoleWithPermissions = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isAssignable: boolean;
  permissions: Permission[];
  createdAt: Date;
  updatedAt: Date;
};

export type CreateRoleData = {
  slug: string;
  name: string;
  description?: string;
  isAssignable: boolean;
  permissions: Permission[];
};

export type RoleRowWithPermissions = Role & { permissions: { permission: string }[] };

/** What a permission write is judged on, read under the role's row lock. */
export type RolePermissionWriteFacts = {
  isSystem: boolean;
  before: string[];
  userCount: number;
};

export type ReplacedRolePermissions = {
  role: Role & { permissions: { permission: string }[] };
  before: string[];
  userCount: number;
};

export type UserRoleFacts = {
  role: string;
  roleId: string | null;
};

export type UpdateRoleData = {
  name?: string;
  description?: string;
  isAssignable?: boolean;
};
