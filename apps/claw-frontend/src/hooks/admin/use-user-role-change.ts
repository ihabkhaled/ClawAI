import { useCallback, useState } from 'react';

import { useRoleOptions } from '@/hooks/admin/use-role-options';
import type { AdminUser } from '@/types';
import type {
  PendingRoleChange,
  RoleSelection,
  UseUserRoleChangeReturn,
} from '@/types/role-selection.types';
import { currentRoleValue, roleSelectionFromValue } from '@/utilities/role-selection.utility';

/**
 * The users table's role picker: a different role is confirmed first, because saving it signs the
 * user out of every device. Choosing the current one changes nothing.
 */
export function useUserRoleChange(): UseUserRoleChangeReturn {
  const options = useRoleOptions();
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [pendingRoleChange, setPending] = useState<PendingRoleChange | null>(null);
  const { roles } = options;

  const chooseRole = useCallback(
    (user: AdminUser, value: string): void => {
      setEditingUserId(null);
      if (value !== currentRoleValue(roles, user)) {
        setPending({ userId: user.id, username: user.username, value });
      }
    },
    [roles],
  );

  const confirmRoleChange = useCallback(
    (onChangeRole: (userId: string, selection: RoleSelection) => void): void => {
      const selection =
        pendingRoleChange === null ? null : roleSelectionFromValue(pendingRoleChange.value);
      if (pendingRoleChange !== null && selection !== null) {
        onChangeRole(pendingRoleChange.userId, selection);
      }
      setPending(null);
    },
    [pendingRoleChange],
  );

  return {
    roles,
    isRolePickerUnavailable: options.isUnavailable,
    editingUserId,
    setEditingUserId,
    chooseRole,
    pendingRoleChange,
    confirmRoleChange,
    cancelRoleChange: () => setPending(null),
  };
}
