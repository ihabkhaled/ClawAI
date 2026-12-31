import { Eye, MoreHorizontal } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UserStatus } from '@/enums';
import { useMenuAction } from '@/hooks/common/use-menu-action';
import type { UserRowActionsProps } from '@/types';
import { resolveAdminUserCapability } from '@/utilities/admin-user-capability.utility';

/**
 * One users-table row: View details stays in the row, every other action lives behind More, so the
 * row stays one line high and the table fits a 1440px screen. Gating is unchanged: each item keeps
 * the permission or capability it had as a button, and dialogs are opened by the table.
 */
export function UserRowActions({
  user,
  actor,
  pendingId,
  canViewUsage,
  canViewSubscription,
  isRoleChangePending,
  isDeactivatePending,
  isReactivatePending,
  isActivatePending,
  isUpdateUserPending,
  isTemporaryPasswordPending,
  isUnbanPending,
  onViewDetails,
  onViewUsage,
  onViewSubscription,
  onEdit,
  onTemporaryPassword,
  onActivate,
  onReactivate,
  onDeactivate,
  onBan,
  onUnban,
  t,
}: UserRowActionsProps): ReactElement {
  const { triggerRef, runAfterClose, onCloseAutoFocus } = useMenuAction();
  const capability = resolveAdminUserCapability(user, actor);
  return (
    <div className="flex justify-end gap-2">
      <Button
        variant="outline"
        size="icon"
        aria-label={t('admin.viewUserDetails')}
        title={t('admin.viewUserDetails')}
        onClick={() => onViewDetails(user)}
      >
        <Eye className="h-4 w-4" aria-hidden="true" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="outline"
            size="icon"
            aria-label={t('admin.userMoreActions', { username: user.username })}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={onCloseAutoFocus}>
          {/*
            Each statistics item is gated on the permission ITS OWN endpoint enforces, not on the
            ADMIN_USERS_MANAGE that gates this page, so no user-manager is offered a 403.
          */}
          {canViewUsage ? (
            <DropdownMenuItem
              className="whitespace-normal"
              onSelect={() => runAfterClose(() => onViewUsage(user))}
            >
              {t('admin.userUsageAction')}
            </DropdownMenuItem>
          ) : null}
          {canViewSubscription ? (
            <DropdownMenuItem
              className="whitespace-normal"
              onSelect={() => runAfterClose(() => onViewSubscription(user))}
            >
              {t('admin.userSubscriptionAction')}
            </DropdownMenuItem>
          ) : null}
          {canViewUsage || canViewSubscription ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem
            className="whitespace-normal"
            disabled={!capability.canEditProfile || isUpdateUserPending}
            onSelect={() => runAfterClose(() => onEdit(user))}
          >
            {t('admin.editUser')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="whitespace-normal"
            disabled={
              !capability.canRotatePassword || (isTemporaryPasswordPending && pendingId === user.id)
            }
            onSelect={() => runAfterClose(() => onTemporaryPassword(user.id))}
          >
            {t('admin.issueTemporaryPassword')}
          </DropdownMenuItem>
          {user.status === UserStatus.PENDING ? (
            <DropdownMenuItem
              className="whitespace-normal"
              disabled={!capability.canChangeStatus || isActivatePending}
              onSelect={() => onActivate(user.id)}
            >
              {t('admin.activatePendingUser')}
            </DropdownMenuItem>
          ) : null}
          {/*
            Suspension is reversible, so the item follows the account's status: Reactivate only for
            SUSPENDED (what it undoes), Deactivate otherwise, PENDING included.
          */}
          {user.status === UserStatus.SUSPENDED ? (
            <DropdownMenuItem
              className="whitespace-normal"
              disabled={!capability.canChangeStatus || isReactivatePending || isRoleChangePending}
              onSelect={() => onReactivate(user.id)}
            >
              {t('admin.reactivate')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          {user.isBanned ? (
            <DropdownMenuItem
              className="whitespace-normal"
              disabled={!capability.canBan || isUnbanPending}
              onSelect={() => onUnban(user.id)}
            >
              {t('admin.unbanAction')}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive whitespace-normal"
              disabled={!capability.canBan}
              onSelect={() => runAfterClose(() => onBan(user))}
            >
              {t('admin.banAction')}
            </DropdownMenuItem>
          )}
          {user.status === UserStatus.SUSPENDED ? null : (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive whitespace-normal"
              disabled={!capability.canChangeStatus || isDeactivatePending || isRoleChangePending}
              onSelect={() => runAfterClose(() => onDeactivate(user.id))}
            >
              {t('admin.deactivate')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
