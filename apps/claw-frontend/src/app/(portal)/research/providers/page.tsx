'use client';

import { Globe, Plus } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { FetchStrategiesCard } from '@/components/research/fetch-strategies-card';
import { ResearchProviderDeleteConfirm } from '@/components/research/research-provider-delete-confirm';
import { ResearchProviderEditDialog } from '@/components/research/research-provider-edit-dialog';
import { ResearchProviderForm } from '@/components/research/research-provider-form';
import { ResearchProviderTable } from '@/components/research/research-provider-table';
import { ResearchProviderTemplateToolbar } from '@/components/research/research-provider-template-toolbar';
import { ResearchProviderVendorBar } from '@/components/research/research-provider-vendor-bar';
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
            <div className="flex flex-wrap items-center gap-2">
              <ResearchProviderTemplateToolbar />
              <Button onClick={ctrl.openCreate}>
                <Plus className="me-2 size-4" />
                {ctrl.t('research.providers.createButton')}
              </Button>
            </div>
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
            kinds={ctrl.kinds}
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
            engines={ctrl.edit.engines}
          />
          <ResearchProviderDeleteConfirm
            provider={ctrl.pendingDelete}
            onConfirm={() => void ctrl.confirmDelete()}
            onCancel={ctrl.cancelDelete}
            isPending={ctrl.isDeletePending}
          />
        </>
      ) : null}

      <FetchStrategiesCard />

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
        <ResearchProviderVendorBar
          providers={ctrl.providers}
          templates={ctrl.templates}
          vendor={ctrl.view.vendor}
          onVendorChange={ctrl.view.setVendor}
          canWrite={ctrl.canWrite}
        />
      ) : null}
      {!ctrl.isLoading && ctrl.providers.length > 0 ? (
        <ResearchProviderTable
          t={ctrl.t}
          view={ctrl.view}
          canWrite={ctrl.canWrite}
          isDeletePending={ctrl.isDeletePending}
          templates={ctrl.templates}
          onEdit={ctrl.edit.openEdit}
          onDelete={ctrl.requestDelete}
        />
      ) : null}
    </div>
  );
}
