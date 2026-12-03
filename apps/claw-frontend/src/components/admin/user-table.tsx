'use client';

import { Eye } from 'lucide-react';

import { AssignPlanDialog } from '@/components/admin/assign-plan-dialog';
import { BanUserDialog } from '@/components/admin/ban-user-dialog';
import { EditUserDialog } from '@/components/admin/edit-user-dialog';
import { RoleSelect } from '@/components/admin/role-select';
import { SetPasswordDialog } from '@/components/admin/set-password-dialog';
import { TemporaryPasswordDialog } from '@/components/admin/temporary-password-dialog';
import { UserDetailDialog } from '@/components/admin/user-detail-dialog';
import { UserLinkedAccountsDialog } from '@/components/admin/user-linked-accounts/user-linked-accounts-dialog';
import { UserPresenceDot } from '@/components/admin/user-presence-dot';
import { UserSubscriptionDialog } from '@/components/admin/user-statistics/user-subscription-dialog';
import { UserUsageDialog } from '@/components/admin/user-statistics/user-usage-dialog';
import { ClientBadges } from '@/components/common/client-badges';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DataTable } from '@/components/common/data-table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { UserStatus } from '@/enums';
import { useUserTableState } from '@/hooks/admin/use-user-table-state';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { AdminUser, DataTableColumn, UserTableProps } from '@/types';
import { resolveAdminUserCapability } from '@/utilities/admin-user-capability.utility';
import {
  countryFlagEmoji,
  formatAdminTimestamp,
  formatCountryLabel,
  formatRegistrationIp,
  isAutoSuspension,
  resolvePresenceState,
} from '@/utilities/admin-user-management.utility';
import { resolveRoleBadgeVariant, resolveUserInitial } from '@/utilities/admin-user.utility';
import {
  buildRoleOptions,
  currentRoleValue,
  customRoleOf,
} from '@/utilities/role-selection.utility';

export function UserTable({
  users,
  plans,
  actor,
  pendingId,
  onChangeRole,
  onDeactivate,
  onReactivate,
  onActivate,
  onAssignPlan,
  onUpdateUser,
  onTemporaryPassword,
  isRoleChangePending,
  isDeactivatePending,
  isReactivatePending,
  isActivatePending,
  isAssignPlanPending,
  isUpdateUserPending,
  isTemporaryPasswordPending,
  security,
}: UserTableProps): React.ReactElement {
  const {
    editingUserId,
    setEditingUserId,
    roles,
    isRolePickerUnavailable,
    chooseRole,
    pendingRoleChange,
    confirmRoleChange,
    cancelRoleChange,
    editUser,
    openEditUser,
    closeEditUser,
    submitEditUser,
    temporaryPasswordUserId,
    requestTemporaryPassword,
    cancelTemporaryPassword,
    confirmTemporaryPassword,
    assignPlanUser,
    assignPlanTargetId,
    openAssignPlan,
    closeAssignPlan,
    canViewUsage,
    canViewSubscription,
    usageUser,
    openUsage,
    closeUsage,
    subscriptionUser,
    openSubscription,
    closeSubscription,
    detailUser,
    openDetail,
    closeDetail,
    banUser,
    openBan,
    closeBan,
    passwordUser,
    openPassword,
    closePassword,
    linkedAccountsUser,
    openLinkedAccounts,
    closeLinkedAccounts,
  } = useUserTableState();
  const { t, locale } = useTranslation();
  const activePlans = plans.filter((plan) => plan.isActive);

  const columns: DataTableColumn<AdminUser>[] = [
    {
      key: 'username',
      header: t('admin.colUsername'),
      render: (user) => (
        <div className="flex items-center gap-3">
          <UserPresenceDot state={resolvePresenceState(user.lastSeenAt)} t={t} />
          <Avatar className="h-9 w-9">
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {resolveUserInitial(user)}
            </AvatarFallback>
          </Avatar>
          <span className="font-medium">{user.username}</span>
          <ClientBadges clients={user.onlineClients} t={t} />
        </div>
      ),
      renderMobileTitle: (user) => (
        <div className="flex items-center gap-3">
          <UserPresenceDot state={resolvePresenceState(user.lastSeenAt)} t={t} />
          <Avatar className="h-9 w-9">
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {resolveUserInitial(user)}
            </AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <span className="truncate">{user.username}</span>
            <span className="text-muted-foreground truncate text-xs font-normal">{user.email}</span>
            <ClientBadges clients={user.onlineClients} t={t} />
          </div>
        </div>
      ),
    },
    {
      key: 'email',
      header: t('admin.colEmail'),
      render: (user) => <span className="text-muted-foreground text-sm">{user.email}</span>,
    },
    {
      key: 'registration',
      header: t('admin.colRegistration'),
      render: (user) => (
        <div className="flex flex-col text-sm" data-testid={`registration-${user.id}`}>
          <span className="font-mono text-xs">{formatRegistrationIp(user.registrationIp)}</span>
          <span className="text-muted-foreground text-xs">
            {countryFlagEmoji(user.registrationCountryCode)}{' '}
            {formatCountryLabel(user.registrationCountryCode, locale)}
          </span>
        </div>
      ),
    },
    {
      key: 'role',
      header: t('admin.colRole'),
      render: (user) =>
        editingUserId === user.id ? (
          <RoleSelect
            id={`user-role-${user.id}`}
            label={t('admin.colRole')}
            value={currentRoleValue(roles, user)}
            options={buildRoleOptions({
              roles,
              canAssignAdmin: actor?.isSuperAdmin === true,
              current: user,
            })}
            onChange={(value) => chooseRole(user, value)}
            className="w-44"
            t={t}
          />
        ) : (
          <Badge
            variant={resolveRoleBadgeVariant(user.role)}
            className="cursor-pointer"
            title={
              isRolePickerUnavailable ? t('featureAccess.rbac.rolePickerUnavailable') : undefined
            }
            onClick={() => {
              if (
                !isRolePickerUnavailable &&
                resolveAdminUserCapability(user, actor).canChangeRole
              ) {
                setEditingUserId(user.id);
              }
            }}
          >
            {customRoleOf(roles, user)?.name ?? user.role}
          </Badge>
        ),
    },
    {
      key: 'status',
      header: t('admin.colStatus'),
      render: (user) => {
        const isActive = user.status === UserStatus.ACTIVE;
        return (
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-block h-2 w-2 rounded-full',
                isActive ? 'bg-success' : 'bg-muted-foreground/40',
              )}
              aria-hidden="true"
            />
            <span
              className={cn(
                'text-sm font-medium',
                isActive ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {user.status}
            </span>
            {user.isBanned ? (
              <Badge
                variant="destructive"
                title={
                  user.banPermanent || user.bannedUntil === null
                    ? t('admin.detailBannedPermanent')
                    : t(
                        isAutoSuspension(user)
                          ? 'admin.detailAutoSuspendedUntil'
                          : 'admin.detailBannedUntil',
                        { date: formatAdminTimestamp(user.bannedUntil, locale) },
                      )
                }
              >
                {t(isAutoSuspension(user) ? 'admin.autoSuspendedBadge' : 'admin.bannedBadge')}
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'plan',
      header: t('admin.planColumn'),
      render: (user) => (
        <Select
          value={user.activePlanId ?? undefined}
          disabled={
            !resolveAdminUserCapability(user, actor).canAssignPlan ||
            (isAssignPlanPending && pendingId === user.id)
          }
          onValueChange={(value) => openAssignPlan(user, value)}
        >
          <SelectTrigger className="w-[160px]" aria-label={t('admin.assignPlan')}>
            <SelectValue placeholder={t('admin.noPlan')} />
          </SelectTrigger>
          <SelectContent>
            {activePlans.map((plan) => (
              <SelectItem key={plan.id} value={plan.id}>
                {plan.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ),
    },
    {
      key: 'joined',
      header: t('admin.colJoined'),
      render: (user) => (
        <span className="text-muted-foreground text-sm">
          {new Date(user.createdAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('admin.colActions'),
      className: 'text-end',
      // Suspension is reversible, so the action cell follows the account's
      // status instead of offering a single button that greys out forever. A
      // suspended user previously had no action available here at all, which
      // made the admin page a one-way door and forced a database round trip to
      // undo an ordinary mistake.
      //
      // Reactivate appears only for SUSPENDED, because that is precisely what
      // it undoes. A PENDING account has not been suspended, so it keeps the
      // Deactivate action rather than being silently approved by a button
      // labelled "reactivate".
      render: (user) => (
        <div className="touch:grid touch:w-full touch:min-w-0 touch:grid-cols-2 flex min-w-56 flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-auto py-1.5"
            aria-label={t('admin.viewUserDetails')}
            title={t('admin.viewUserDetails')}
            onClick={() => openDetail(user)}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
          </Button>
          {/*
            Each statistics button is gated on the permission ITS OWN endpoint
            enforces, not on the ADMIN_USERS_MANAGE that gates this page. The
            two are separate powers, so gating these on the page's permission
            would hand a user-manager a control that 403s on every click.
          */}
          {canViewUsage ? (
            <Button
              variant="outline"
              size="sm"
              className="h-auto py-1.5"
              onClick={() => openUsage(user)}
            >
              <span className="min-w-0 text-center leading-tight whitespace-normal">
                {t('admin.userUsageAction')}
              </span>
            </Button>
          ) : null}
          {canViewSubscription ? (
            <Button
              variant="outline"
              size="sm"
              className="h-auto py-1.5"
              onClick={() => openSubscription(user)}
            >
              <span className="min-w-0 text-center leading-tight whitespace-normal">
                {t('admin.userSubscriptionAction')}
              </span>
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="h-auto py-1.5"
            disabled={
              !resolveAdminUserCapability(user, actor).canRotatePassword ||
              (isTemporaryPasswordPending && pendingId === user.id)
            }
            onClick={() => requestTemporaryPassword(user.id)}
          >
            <span className="min-w-0 text-center leading-tight whitespace-normal">
              {t('admin.issueTemporaryPassword')}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-auto py-1.5"
            disabled={
              !resolveAdminUserCapability(user, actor).canEditProfile || isUpdateUserPending
            }
            onClick={() => openEditUser(user)}
          >
            <span className="text-center leading-tight whitespace-normal">
              {t('admin.editUser')}
            </span>
          </Button>
          {user.isBanned ? (
            <Button
              variant="outline"
              size="sm"
              className="h-auto py-1.5"
              disabled={!resolveAdminUserCapability(user, actor).canBan || security.isUnbanPending}
              onClick={() => security.onUnban(user.id)}
            >
              {t('admin.unbanAction')}
            </Button>
          ) : (
            <Button
              variant="destructive"
              size="sm"
              className="h-auto py-1.5"
              disabled={!resolveAdminUserCapability(user, actor).canBan}
              onClick={() => openBan(user)}
            >
              {t('admin.banAction')}
            </Button>
          )}
          {user.status === UserStatus.PENDING ? (
            <Button
              variant="outline"
              size="sm"
              disabled={
                !resolveAdminUserCapability(user, actor).canChangeStatus || isActivatePending
              }
              onClick={() => onActivate(user.id)}
            >
              <span className="min-w-0 text-center leading-tight whitespace-normal">
                {t('admin.activatePendingUser')}
              </span>
            </Button>
          ) : null}
          {user.status === UserStatus.SUSPENDED ? (
            <Button
              variant="outline"
              size="sm"
              disabled={
                !resolveAdminUserCapability(user, actor).canChangeStatus ||
                isReactivatePending ||
                isRoleChangePending
              }
              onClick={() => onReactivate(user.id)}
            >
              {t('admin.reactivate')}
            </Button>
          ) : (
            <Button
              variant="destructive"
              size="sm"
              disabled={
                !resolveAdminUserCapability(user, actor).canChangeStatus ||
                isDeactivatePending ||
                isRoleChangePending
              }
              onClick={() => onDeactivate(user.id)}
            >
              {t('admin.deactivate')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        data={users}
        keyExtractor={(user) => user.id}
        emptyMessage={t('admin.noUsers')}
        mobileTitleKey="username"
        // Eight columns: the narrower cell padding pays for the width the action buttons need.
        className="[&_td]:px-2 [&_th]:px-2"
      />
      <ConfirmDialog
        open={pendingRoleChange !== null}
        onOpenChange={(open) => (open ? undefined : cancelRoleChange())}
        title={t('featureAccess.rbac.changeRoleTitle', {
          user: pendingRoleChange?.username ?? '',
        })}
        description={t('featureAccess.rbac.signOutWarning')}
        confirmLabel={t('featureAccess.rbac.changeRoleConfirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => confirmRoleChange(onChangeRole)}
      />
      <EditUserDialog
        open={editUser !== null}
        user={editUser}
        actor={actor}
        isSaving={isUpdateUserPending}
        isRotating={isTemporaryPasswordPending}
        onClose={closeEditUser}
        onSave={(userId, data) => submitEditUser(userId, data, onUpdateUser)}
        onRotatePassword={requestTemporaryPassword}
        onSetPassword={openPassword}
        onBan={openBan}
        onUnban={security.onUnban}
        isUnbanning={security.isUnbanPending}
        locale={locale}
        t={t}
      />
      <UserDetailDialog
        open={detailUser !== null}
        user={detailUser}
        planName={plans.find((plan) => plan.id === detailUser?.activePlanId)?.name ?? null}
        locale={locale}
        actor={actor}
        onClose={closeDetail}
        onEdit={(user) => {
          closeDetail();
          openEditUser(user);
        }}
        onBan={(user) => {
          closeDetail();
          openBan(user);
        }}
        onUnban={(userId) => {
          closeDetail();
          security.onUnban(userId);
        }}
        onShowLinkedAccounts={(user) => {
          closeDetail();
          openLinkedAccounts(user);
        }}
        t={t}
      />
      <UserLinkedAccountsDialog
        open={linkedAccountsUser !== null}
        user={linkedAccountsUser}
        locale={locale}
        onClose={closeLinkedAccounts}
        t={t}
      />
      <BanUserDialog
        open={banUser !== null}
        user={banUser}
        isSaving={security.isBanPending}
        onClose={closeBan}
        onConfirm={security.onBan}
        t={t}
      />
      <SetPasswordDialog
        open={passwordUser !== null}
        user={passwordUser}
        isSaving={security.isSetPasswordPending}
        onClose={closePassword}
        onConfirm={security.onSetPassword}
        t={t}
      />
      <TemporaryPasswordDialog
        open={temporaryPasswordUserId !== null}
        isPending={
          isTemporaryPasswordPending &&
          temporaryPasswordUserId !== null &&
          pendingId === temporaryPasswordUserId
        }
        onCancel={cancelTemporaryPassword}
        onConfirm={() => confirmTemporaryPassword(onTemporaryPassword)}
        t={t}
      />
      <AssignPlanDialog
        open={assignPlanUser !== null}
        user={assignPlanUser}
        targetPlanId={assignPlanTargetId}
        isTrialPlan={activePlans.some((plan) => plan.id === assignPlanTargetId && plan.isTrial)}
        isSaving={isAssignPlanPending}
        onClose={closeAssignPlan}
        onSave={(userId, planId, duration, grantReason, unit) => {
          onAssignPlan(userId, planId, duration, grantReason, unit);
          closeAssignPlan();
        }}
        t={t}
      />
      <UserUsageDialog open={usageUser !== null} user={usageUser} onClose={closeUsage} t={t} />
      <UserSubscriptionDialog
        open={subscriptionUser !== null}
        user={subscriptionUser}
        onClose={closeSubscription}
        t={t}
      />
    </>
  );
}
