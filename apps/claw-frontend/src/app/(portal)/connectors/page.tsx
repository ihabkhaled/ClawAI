'use client';

import { Plus, Plug } from 'lucide-react';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { ConnectorCard } from '@/components/connectors/connector-card';
import { ConnectorForm } from '@/components/connectors/connector-form';
import { SkippedProvidersCard } from '@/components/connectors/skipped-providers-card';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useConfirmAction } from '@/hooks/common/use-confirm-action';
import { useConnectorsPage } from '@/hooks/connectors/use-connectors-page';
import { useSkippedProviders } from '@/hooks/connectors/use-skipped-providers';
import { useTranslation } from '@/lib/i18n';
import type { Connector } from '@/types';

function ConnectorsContent({
  isLoading,
  connectors,
  handleOpenCreate,
  testConnector,
  syncModels,
  handleOpenEdit,
  deleteConnector,
  isTestPending,
  isSyncPending,
  t,
}: {
  isLoading: boolean;
  connectors: Connector[];
  handleOpenCreate: () => void;
  testConnector: (id: string) => void;
  syncModels: (id: string) => void;
  handleOpenEdit: (connector: Connector) => void;
  deleteConnector: (id: string) => void;
  isTestPending: boolean;
  isSyncPending: boolean;
  t: (key: string) => string;
}): React.ReactElement {
  if (isLoading) {
    return <LoadingSpinner label={t('connectors.loadingConnectors')} />;
  }

  if (connectors.length === 0) {
    return (
      <EmptyState
        icon={Plug}
        title={t('connectors.noConnectors')}
        description={t('connectors.noConnectorsDesc')}
        action={
          <Button onClick={handleOpenCreate}>
            <Plus className="me-2 h-4 w-4" />
            {t('connectors.addConnector')}
          </Button>
        }
      />
    );
  }

  return (
    // Columns follow the width of the content area, not the window: beside the 256px sidebar a
    // tablet has far less room than its viewport suggests.
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @4xl:grid-cols-3">
        {connectors.map((connector) => (
          <ConnectorCard
            key={connector.id}
            connector={connector}
            onTest={testConnector}
            onSync={syncModels}
            onEdit={handleOpenEdit}
            onDelete={deleteConnector}
            isTestPending={isTestPending}
            isSyncPending={isSyncPending}
          />
        ))}
      </div>
    </div>
  );
}

export default function ConnectorsPage() {
  const {
    connectors,
    isLoading,
    isError,
    error,
    isFormOpen,
    setIsFormOpen,
    editingConnector,
    handleOpenCreate,
    handleOpenEdit,
    handleFormSubmit,
    isFormPending,
    deleteConnector,
    testConnector,
    isTestPending,
    syncModels,
    isSyncPending,
  } = useConnectorsPage();

  const { t } = useTranslation();
  const skipped = useSkippedProviders(connectors);
  const removal = useConfirmAction(deleteConnector, (id) => ({
    title: t('connectors.deleteConfirmTitle'),
    description: t('connectors.deleteConfirmDesc', {
      name: connectors.find((connector) => connector.id === id)?.name ?? '',
    }),
    confirmLabel: t('common.delete'),
    cancelLabel: t('common.cancel'),
  }));

  if (isError) {
    return (
      <div>
        <PageHeader title={t('connectors.title')} description={t('connectors.description')} />
        <div className="flex items-center justify-center py-12">
          <p className="text-destructive text-sm">{error?.message ?? t('connectors.loadFailed')}</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={t('connectors.title')}
        description={t('connectors.description')}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={ROUTES.CONNECTOR_PROVIDERS}>{t('providerManagement.title')}</Link>
            </Button>
            <Button onClick={handleOpenCreate}>
              <Plus className="me-2 h-4 w-4" />
              {t('connectors.addConnector')}
            </Button>
          </>
        }
      />

      {skipped.isVisible ? (
        <SkippedProvidersCard
          rows={skipped.rows}
          isLoading={skipped.isLoading}
          isError={skipped.isError}
          isPartial={skipped.isPartial}
          clearingProvider={skipped.clearingProvider}
          onClear={skipped.clear}
          t={t}
        />
      ) : null}

      <ConnectorsContent
        isLoading={isLoading}
        connectors={connectors}
        handleOpenCreate={handleOpenCreate}
        testConnector={testConnector}
        syncModels={syncModels}
        handleOpenEdit={handleOpenEdit}
        deleteConnector={removal.request}
        isTestPending={isTestPending}
        isSyncPending={isSyncPending}
        t={t}
      />

      <ConnectorForm
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        onSubmit={handleFormSubmit}
        isPending={isFormPending}
        connector={editingConnector}
      />
      <ConfirmDialog {...removal.confirmDialogProps} />
    </div>
  );
}
