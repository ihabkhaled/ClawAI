'use client';

import { UserPlus } from 'lucide-react';
import type { ReactElement } from 'react';

import { AccessDenied } from '@/components/admin/access-denied';
import { CreateUserDialog } from '@/components/admin/create-user-dialog';
import { PresenceSummaryCards } from '@/components/admin/presence-summary-cards';
import { UserFilters } from '@/components/admin/user-filters';
import { UsersContent } from '@/components/admin/users-content';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { UserRole } from '@/enums';
import { useAdminUsersPage } from '@/hooks/admin/use-admin-users-page';
import { useConfirmAction } from '@/hooks/common/use-confirm-action';

export default function AdminUsersPage(): ReactElement {
  const admin = useAdminUsersPage();
  const totalPages = admin.usersMeta?.totalPages ?? 1;
  const deactivation = useConfirmAction(admin.handleDeactivate, (id) => ({
    title: admin.t('admin.deactivateConfirmTitle'),
    description: admin.t('admin.deactivateConfirmDesc', {
      username: admin.users.find((row) => row.id === id)?.username ?? '',
    }),
    confirmLabel: admin.t('admin.deactivate'),
    cancelLabel: admin.t('common.cancel'),
  }));
  let content: ReactElement;
  if (admin.user && admin.user.role !== UserRole.ADMIN) {
    return <AccessDenied t={admin.t} />;
  }
  if (admin.usersQuery.isLoading) {
    content = <p>{admin.t('admin.loadingUsers')}</p>;
  } else if (admin.usersQuery.isError) {
    content = (
      <div role="alert" className="text-red-600">
        <p>{admin.t('admin.loadUsersFailedDesc')}</p>
        <Button onClick={admin.onRetry} variant="outline" className="mt-2">
          {admin.t('common.retry')}
        </Button>
      </div>
    );
  } else if (admin.users.length === 0) {
    content = <p>{admin.t('admin.noUsers')}</p>;
  } else {
    content = (
      <>
        <UsersContent
          isLoading={false}
          isError={false}
          users={admin.users}
          plans={admin.plans}
          actor={admin.actor}
          pendingId={admin.actionPending}
          onChangeRole={admin.handleChangeRole}
          onDeactivate={deactivation.request}
          onReactivate={admin.handleReactivate}
          onActivate={admin.handleActivate}
          onAssignPlan={admin.handleAssignPlan}
          onUpdateUser={admin.handleUpdateUser}
          onTemporaryPassword={admin.handleTemporaryPassword}
          isRoleChangePending={admin.isRoleChangePending}
          isDeactivatePending={admin.isDeactivatePending}
          isReactivatePending={admin.isReactivatePending}
          isActivatePending={admin.isActivatePending}
          isAssignPlanPending={admin.isAssignPlanPending}
          isUpdateUserPending={admin.isUpdateUserPending}
          isTemporaryPasswordPending={admin.isTemporaryPasswordPending}
          security={admin.security}
          t={admin.t}
        />
        <Pagination
          page={admin.page}
          pageSize={admin.pageSize}
          totalPages={totalPages}
          totalItems={admin.usersMeta?.total ?? 0}
          onPageChange={admin.setPage}
          onPageSizeChange={admin.setPageSize}
          t={admin.t}
        />
      </>
    );
  }
  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title={admin.t('adminUsers.title')}
        description={admin.t('adminUsers.description')}
        actions={
          <Button onClick={admin.createDialog.open}>
            <UserPlus className="me-2 h-4 w-4" aria-hidden="true" />
            {admin.t('admin.createUser')}
          </Button>
        }
      />
      <CreateUserDialog
        open={admin.createDialog.isOpen}
        isSaving={admin.isCreateUserPending}
        canCreateAdmin={admin.actor?.isSuperAdmin === true}
        onClose={admin.createDialog.close}
        onCreate={admin.handleCreateUser}
        t={admin.t}
      />
      <PresenceSummaryCards
        summary={admin.presenceSummary}
        activeFilter={admin.presenceFilter}
        onSelectFilter={admin.setPresenceFilter}
        t={admin.t}
      />
      <UserFilters
        t={admin.t}
        plans={admin.plans}
        search={admin.search}
        setSearch={admin.setSearch}
        roleFilter={admin.roleFilter}
        setRoleFilter={admin.setRoleFilter}
        planFilter={admin.planFilter}
        setPlanFilter={admin.setPlanFilter}
        statusFilter={admin.statusFilter}
        setStatusFilter={admin.setStatusFilter}
        verificationFilter={admin.verificationFilter}
        setVerificationFilter={admin.setVerificationFilter}
        clientFilter={admin.clientFilter}
        setClientFilter={admin.setClientFilter}
      />
      {content}
      <ConfirmDialog {...deactivation.confirmDialogProps} />
    </div>
  );
}
