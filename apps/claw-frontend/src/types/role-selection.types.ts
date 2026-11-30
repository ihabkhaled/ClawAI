import type { UserRole } from '@/enums';
import type { AdminUser } from '@/types/audit.types';

/** Exactly one of a built-in role, or any role by id (how a custom role is picked). */
export type RoleSelection =
  { role: UserRole; roleId?: undefined } | { roleId: string; role?: undefined };

export type RoleOption = {
  /** `enum:USER` for a built-in role, `role:<id>` for a custom one. */
  value: string;
  /** A translation key (built-in) or the custom role's own name. */
  labelKey: string | null;
  name: string | null;
  /** True for a custom role that may not be assigned: shown as current, never picked. */
  isDisabled: boolean;
};

export type RoleOptionsInput = {
  /** Null while the role list could not be read. */
  roles: ReadonlyArray<{
    id: string;
    name: string;
    isSystem: boolean;
    isAssignable: boolean;
  }> | null;
  canAssignAdmin: boolean;
  /** The edited user, so their current role is always listed. */
  current: { role: string; roleId: string | null } | null;
};

export type UseRoleOptionsResult = {
  roles: RoleOptionsInput['roles'];
  /** True when this account may not read roles: a change could overwrite a custom role. */
  isUnavailable: boolean;
  isLoading: boolean;
};

export type UseUserRoleChangeReturn = {
  roles: RoleOptionsInput['roles'];
  isRolePickerUnavailable: boolean;
  editingUserId: string | null;
  setEditingUserId: (userId: string | null) => void;
  chooseRole: (user: AdminUser, value: string) => void;
  pendingRoleChange: PendingRoleChange | null;
  confirmRoleChange: (onChangeRole: (userId: string, selection: RoleSelection) => void) => void;
  cancelRoleChange: () => void;
};

export type PendingRoleChange = {
  userId: string;
  username: string;
  value: string;
};
