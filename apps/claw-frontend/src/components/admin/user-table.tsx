'use client';

import { AssignPlanDialog } from '@/components/admin/assign-plan-dialog';
import { BanUserDialog } from '@/components/admin/ban-user-dialog';
import { EditUserDialog } from '@/components/admin/edit-user-dialog';
import { RoleSelect } from '@/components/admin/role-select';
import { SetPasswordDialog } from '@/components/admin/set-password-dialog';
import { TemporaryPasswordDialog } from '@/components/admin/temporary-password-dialog';
import { UserDetailDialog } from '@/components/admin/user-detail-dialog';
import { UserLinkedAccountsDialog } from '@/components/admin/user-linked-accounts/user-linked-accounts-dialog';
import { UserPresenceDot } from '@/components/admin/user-presence-dot';
import { UserRowActions } from '@/components/admin/user-row-actions';
import { UserSubscriptionDialog } from '@/components/admin/user-statistics/user-subscription-dialog';
import { UserUsageDialog } from '@/components/admin/user-statistics/user-usage-dialog';
import { ClientBadges } from '@/components/common/client-badges';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DataTable } from '@/components/common/data-table';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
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
          <Avatar className="h-9 w-9 shrink-0">
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {resolveUserInitial(user)}
            </AvatarFallback>
          </Avatar>
          {/* A long name wraps instead of widening the table past a 1440px screen. */}
          <div className="flex max-w-44 min-w-24 flex-col gap-1">
            <span className="font-medium break-all">{user.username}</span>
            <ClientBadges clients={user.onlineClients} t={t} />
          </div>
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
      render: (user) => (
        <span className="text-muted-foreground inline-block max-w-48 min-w-32 text-sm break-all">
          {user.email}
        </span>
      ),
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
            <span
              className="truncate-fixed block max-w-48"
              title={customRoleOf(roles, user)?.name ?? user.role}
            >
              {customRoleOf(roles, user)?.name ?? user.role}
            </span>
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
      render: (user) => (
        <UserRowActions
          user={user}
          actor={actor}
          pendingId={pendingId}
          canViewUsage={canViewUsage}
          canViewSubscription={canViewSubscription}
          isRoleChangePending={isRoleChangePending}
          isDeactivatePending={isDeactivatePending}
          isReactivatePending={isReactivatePending}
          isActivatePending={isActivatePending}
          isUpdateUserPending={isUpdateUserPending}
          isTemporaryPasswordPending={isTemporaryPasswordPending}
          isUnbanPending={security.isUnbanPending}
          onViewDetails={openDetail}
          onViewUsage={openUsage}
          onViewSubscription={openSubscription}
          onEdit={openEditUser}
          onTemporaryPassword={requestTemporaryPassword}
          onActivate={onActivate}
          onReactivate={onReactivate}
          onDeactivate={onDeactivate}
          onBan={openBan}
          onUnban={security.onUnban}
          t={t}
        />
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
