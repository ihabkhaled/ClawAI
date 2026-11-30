'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';

import { useRoleOptions } from '@/hooks/admin/use-role-options';
import {
  adminUserEditSchema,
  type AdminUserEditFormValues,
} from '@/lib/validation/admin-user.schema';
import type { AdminUser, AdminUserUpdateRequest, UseEditUserFormReturn } from '@/types';
import { buildAdminUserUpdate, editUserFormValues } from '@/utilities/admin-user-edit.utility';
import { buildRoleOptions, currentRoleValue } from '@/utilities/role-selection.utility';

export function useEditUserForm(
  user: AdminUser | null,
  onSave: (userId: string, data: AdminUserUpdateRequest) => void,
  canAssignAdmin: boolean,
): UseEditUserFormReturn {
  const { roles, isUnavailable } = useRoleOptions();
  const form = useForm<AdminUserEditFormValues>({
    resolver: zodResolver(adminUserEditSchema),
    mode: 'onChange',
    defaultValues: editUserFormValues(null, null),
  });
  const currentRole = user === null ? '' : currentRoleValue(roles, user);

  // The dialog stays mounted between rows, so the form is refilled whenever the
  // selected user changes rather than only on first render. The role list arriving
  // later only moves the role field's default.
  useEffect(() => {
    form.reset(editUserFormValues(user, roles));
  }, [form, user, roles]);

  const chosenRole = form.watch('role');

  return {
    form,
    roleOptions: buildRoleOptions({ roles, canAssignAdmin, current: user }),
    isRolePickerUnavailable: isUnavailable,
    isRoleChanged: chosenRole !== '' && chosenRole !== currentRole,
    submit: form.handleSubmit((values) => {
      if (user) {
        onSave(user.id, buildAdminUserUpdate(user, values, isUnavailable ? null : roles));
      }
    }),
  };
}
