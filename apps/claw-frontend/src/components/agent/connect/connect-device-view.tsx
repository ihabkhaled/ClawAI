'use client';

import type { ReactElement } from 'react';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { MutationStatus, PairingEmptyStateKind } from '@/enums';
import { useTranslation } from '@/lib/i18n';
import type { ConnectDeviceViewProps } from '@/types/device-component.types';

import { PairingApprovalCard } from './pairing-approval-card';
import { PairingEmptyState } from './pairing-empty-state';

/** One approval screen for both ways a device asks to be linked: a pairing link and a typed code. */
export function ConnectDeviceView({
  page,
  confirmCode = false,
}: ConnectDeviceViewProps): ReactElement {
  const { t } = useTranslation();
  if (page.pairingCode === null) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t('agent.connect.title')}
          description={t('agent.connect.approveDescription')}
        />
        <PairingEmptyState t={t} kind={PairingEmptyStateKind.EXPIRED} />
      </div>
    );
  }
  if (page.approvedDeviceId !== null) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('agent.connect.title')} />
        <PairingEmptyState t={t} kind={PairingEmptyStateKind.SUCCESS} />
      </div>
    );
  }
  if (page.denyStatus === MutationStatus.SUCCESS) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('agent.connect.title')} />
        <PairingEmptyState t={t} kind={PairingEmptyStateKind.DENIED} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('agent.connect.title')}
        description={t('agent.connect.approveDescription')}
      />
      {confirmCode ? (
        <div className="mx-auto max-w-lg space-y-1 text-center">
          <p className="text-muted-foreground text-sm">{t('agent.connect.codeConfirm')}</p>
          <p dir="ltr" className="font-mono text-2xl font-semibold tracking-widest break-all">
            {page.pairingCode}
          </p>
        </div>
      ) : null}
      {page.approveStatus === MutationStatus.PENDING ? (
        <LoadingSpinner label={t('agent.connect.approveButton')} />
      ) : (
        <PairingApprovalCard
          t={t}
          deviceName={page.deviceName}
          setDeviceName={page.setDeviceName}
          selectedScopes={page.selectedScopes}
          setSelectedScopes={page.setSelectedScopes}
          approve={page.approve}
          deny={page.deny}
          isBusy={page.denyStatus === MutationStatus.PENDING}
        />
      )}
      {page.approveStatus === MutationStatus.ERROR ? (
        <p className="text-destructive text-center text-sm">
          {page.approveError instanceof Error ? page.approveError.message : t('agent.loadFailed')}
        </p>
      ) : null}
    </div>
  );
}
