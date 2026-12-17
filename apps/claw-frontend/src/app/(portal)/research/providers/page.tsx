'use client';

import { Globe, Plus } from 'lucide-react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { FetchStrategiesCard } from '@/components/research/fetch-strategies-card';
import { ResearchProviderEditDialog } from '@/components/research/research-provider-edit-dialog';
import { ResearchProviderForm } from '@/components/research/research-provider-form';
import { ResearchProviderTable } from '@/components/research/research-provider-table';
import { Button } from '@/components/ui/button';
import { useResearchProvidersPage } from '@/hooks/research/use-research-providers-page';

export default function ResearchProvidersPage(): React.ReactElement {
  const ctrl = useResearchProvidersPage();

  return (
    <div className="space-y-6">
      <PageHeader
        title={ctrl.t('research.providers.title')}
        description={ctrl.t('research.providers.description')}
        actions={
          ctrl.canWrite ? (
            <Button onClick={ctrl.openCreate}>
              <Plus className="me-2 size-4" />
              {ctrl.t('research.providers.createButton')}
            </Button>
          ) : null
        }
      />

      {ctrl.canWrite ? (
        <>
          <ResearchProviderForm
            open={ctrl.isCreateOpen}
            onOpenChange={(o) => (o ? ctrl.openCreate() : ctrl.closeCreate())}
            form={ctrl.form}
            onSetField={ctrl.setFormField}
            onSubmit={() => void ctrl.handleSubmit()}
            isPending={ctrl.isCreatePending}
            error={ctrl.createError}
          />
          <ResearchProviderEditDialog
            open={ctrl.edit.editing !== null}
            onOpenChange={(o) => (o ? undefined : ctrl.edit.close())}
            provider={ctrl.edit.editing}
            form={ctrl.edit.form}
            onSetField={ctrl.edit.setField}
            onSubmit={() => void ctrl.edit.submit()}
            isSaving={ctrl.edit.isSaving}
            errorKey={ctrl.edit.errorKey}
            isGone={ctrl.edit.isGone}
          />
          <ConfirmDialog
            open={ctrl.pendingDelete !== null}
            onOpenChange={(o) => (o ? undefined : ctrl.cancelDelete())}
            title={ctrl.t('researchProviderEdit.deleteTitle', {
              name: ctrl.pendingDelete?.name ?? '',
            })}
            description={ctrl.t('researchProviderEdit.deleteDescription')}
            confirmLabel={ctrl.t('researchProviderEdit.delete')}
            cancelLabel={ctrl.t('common.cancel')}
            onConfirm={() => void ctrl.confirmDelete()}
            isConfirming={ctrl.isDeletePending}
          />
        </>
      ) : null}

      <FetchStrategiesCard />

      {ctrl.lastTestMessage !== null ? (
        <div role="status" className="border-muted bg-muted/50 rounded border p-3 text-sm">
          {ctrl.lastTestMessage}
        </div>
      ) : null}
      {ctrl.actionError !== null ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-3 text-sm"
        >
          {ctrl.actionError}
        </div>
      ) : null}

      {ctrl.isLoading ? <LoadingSpinner label={ctrl.t('common.loading')} /> : null}
      {ctrl.isError ? (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-4 text-sm"
        >
          {ctrl.t('research.providers.loadFailed')}
        </div>
      ) : null}
      {!ctrl.isLoading && !ctrl.isError && ctrl.providers.length === 0 ? (
        <EmptyState
          icon={Globe}
          title={ctrl.t('research.providers.emptyTitle')}
          description={ctrl.t('research.providers.emptyDescription')}
        />
      ) : null}
      {!ctrl.isLoading && ctrl.providers.length > 0 ? (
        <ResearchProviderTable
          t={ctrl.t}
          view={ctrl.view}
          canWrite={ctrl.canWrite}
          isTestPending={ctrl.isTestPending}
          isDeletePending={ctrl.isDeletePending}
          onTest={ctrl.handleTest}
          onEdit={ctrl.edit.openEdit}
          onDelete={ctrl.requestDelete}
        />
      ) : null}
    </div>
  );
}
