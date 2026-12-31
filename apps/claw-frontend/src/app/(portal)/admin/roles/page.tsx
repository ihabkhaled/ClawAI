'use client';

import { Plus } from 'lucide-react';
import type { ReactElement } from 'react';

import { AccessDenied } from '@/components/admin/access-denied';
import { RoleFormDialog } from '@/components/admin/roles/role-form-dialog';
import { RoleRow } from '@/components/admin/roles/role-row';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { UserRole } from '@/enums';
import { useConfirmAction } from '@/hooks/common/use-confirm-action';
import { useRolesPage } from '@/hooks/roles/use-roles-page';

export default function AdminRolesPage(): ReactElement {
  const {
    t,
    user,
    roles,
    isLoading,
    isError,
    error,
    pendingId,
    mutationError,
    clearMutationError,
    onDeleteRole,
    onRetry,
    dialogOpen,
    setDialogOpen,
    isCreating,
    submitCreate,
    openCreate,
  } = useRolesPage();
  const removal = useConfirmAction(onDeleteRole, (id) => ({
    title: t('adminRoles.deleteConfirmTitle'),
    description: t('adminRoles.deleteConfirmDesc', {
      name: roles.find((role) => role.id === id)?.name ?? '',
    }),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
  }));

  if (user && user.role !== UserRole.ADMIN) {
    return <AccessDenied t={t} />;
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title={t('adminRoles.title')}
        description={t('adminRoles.description')}
        actions={
          <Button type="button" onClick={openCreate}>
            <Plus className="mr-1 h-4 w-4" />
            {t('adminRoles.addRole')}
          </Button>
        }
      />

      {isLoading ? (
        <p className="text-muted-foreground text-sm">{t('adminRoles.loading')}</p>
      ) : null}

      {isError ? (
        <div
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
          role="alert"
        >
          <span>{error?.message ?? t('adminRoles.error')}</span>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}

      {mutationError !== null ? (
        <div
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border p-3 text-sm"
          role="alert"
        >
          <span>{mutationError.message || t('adminRoles.mutationError')}</span>
          <Button type="button" size="sm" variant="ghost" onClick={clearMutationError}>
            {t('common.close')}
          </Button>
        </div>
      ) : null}

      {!isLoading && !isError && roles.length === 0 ? (
        <p className="border-border bg-muted/20 text-muted-foreground rounded-lg border p-6 text-center text-sm">
          {t('adminRoles.empty')}
        </p>
      ) : null}

      {roles.length > 0 ? (
        <div className="flex flex-col gap-3">
          {roles.map((role) => (
            <RoleRow
              key={role.id}
              role={role}
              pendingId={pendingId}
              onDelete={removal.request}
              detailHref={ROUTES.ADMIN_ROLE_DETAIL(role.id)}
              t={t}
            />
          ))}
        </div>
      ) : null}

      <RoleFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSubmitCreate={submitCreate}
        isSubmitting={isCreating}
        submitErrorMessage={mutationError?.message ?? null}
        t={t}
      />
      <ConfirmDialog {...removal.confirmDialogProps} />
    </div>
  );
}
