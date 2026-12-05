'use client';

import type { ReactElement } from 'react';

import { AdminCreditWalletCard } from '@/components/admin/credit/admin-credit-wallet-card';
import { CreditAdjustmentCard } from '@/components/admin/credit/credit-adjustment-card';
import { PageHeader } from '@/components/common/page-header';
import { useAdminCreditPage } from '@/hooks/credit/use-admin-credit-page';

export default function AdminCreditPage(): ReactElement {
  const controller = useAdminCreditPage();
  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title={controller.t('adminCredit.title')}
        description={controller.t('adminCredit.description')}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CreditAdjustmentCard
          form={controller.adjustmentForm}
          isPending={controller.walletLookup.isAdjustPending}
          error={controller.walletLookup.error}
          onSubmit={controller.submitAdjustment}
          t={controller.t}
        />
        <AdminCreditWalletCard
          wallet={controller.walletLookup.wallet}
          userId={controller.walletLookup.lookedUpUserId}
          locale={controller.locale}
          t={controller.t}
        />
      </div>
    </div>
  );
}
