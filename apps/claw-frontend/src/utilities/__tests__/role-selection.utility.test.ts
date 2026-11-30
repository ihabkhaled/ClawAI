import { describe, expect, it } from 'vitest';

import { UserRole } from '@/enums';
import type { AdminUser } from '@/types';
import { buildAdminUserUpdate, editUserFormValues } from '@/utilities/admin-user-edit.utility';
import {
  buildRoleOptions,
  currentRoleValue,
  roleSelectionFromValue,
} from '@/utilities/role-selection.utility';

const ROLES = [
  { id: 'sys-user', name: 'User', isSystem: true, isAssignable: true },
  { id: 'support', name: 'Support', isSystem: false, isAssignable: true },
  { id: 'frozen', name: 'Frozen', isSystem: false, isAssignable: false },
];

const user = {
  id: 'u1',
  username: 'sam',
  firstName: 'Sam',
  lastName: null,
  phone: null,
  role: 'USER',
  roleId: 'support',
} as unknown as AdminUser;

describe('role picker values', () => {
  it('shows a custom role as itself, never as USER', () => {
    expect(currentRoleValue(ROLES, user)).toBe('role:support');
    expect(currentRoleValue(ROLES, { role: 'USER', roleId: 'sys-user' })).toBe('enum:USER');
  });

  it('turns a value into exactly one of role or roleId', () => {
    expect(roleSelectionFromValue('role:support')).toEqual({ roleId: 'support' });
    expect(roleSelectionFromValue('enum:VIEWER')).toEqual({ role: UserRole.VIEWER });
    expect(roleSelectionFromValue('enum:NOPE')).toBeNull();
    expect(roleSelectionFromValue('support')).toBeNull();
  });

  it('offers ADMIN only to who may grant it, and assignable custom roles only', () => {
    const values = buildRoleOptions({ roles: ROLES, canAssignAdmin: false, current: null }).map(
      (option) => option.value,
    );
    expect(values).toEqual(['enum:USER', 'enum:VIEWER', 'enum:OPERATOR', 'role:support']);
  });

  it('keeps an unassignable current role listed, disabled', () => {
    const options = buildRoleOptions({
      roles: ROLES,
      canAssignAdmin: false,
      current: { role: 'USER', roleId: 'frozen' },
    });
    expect(options.find((option) => option.value === 'role:frozen')?.isDisabled).toBe(true);
  });
});

describe('edit user update body', () => {
  it('sends no role when it did not change', () => {
    const update = buildAdminUserUpdate(user, editUserFormValues(user, ROLES), ROLES);
    expect(update).not.toHaveProperty('role');
    expect(update).not.toHaveProperty('roleId');
  });

  it('sends roleId for a newly chosen custom role and role for a built-in one', () => {
    const values = { ...editUserFormValues(user, ROLES), role: 'enum:VIEWER' };
    expect(buildAdminUserUpdate(user, values, ROLES)).toMatchObject({ role: 'VIEWER' });
  });

  it('never sends a role when the role list could not be read', () => {
    // Without the list a custom-role user looks like USER: nothing may be written.
    const update = buildAdminUserUpdate(user, editUserFormValues(user, null), null);
    expect(update).not.toHaveProperty('role');
    expect(update).not.toHaveProperty('roleId');
  });
});
