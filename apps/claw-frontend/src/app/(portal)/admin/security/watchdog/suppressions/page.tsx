'use client';

import type { ReactElement } from 'react';

import { WatchdogFalsePositives } from '@/components/admin/watchdog/watchdog-false-positives';
import { WatchdogSuppressionForm } from '@/components/admin/watchdog/watchdog-suppression-form';
import { WatchdogSuppressionList } from '@/components/admin/watchdog/watchdog-suppression-list';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useWatchdogSuppressionsPage } from '@/hooks/admin/use-watchdog-suppressions-page';

/** `/admin/security/watchdog/suppressions` */
export default function AdminSecurityWatchdogSuppressionsPage(): ReactElement {
  const { t, canManage, rules, falsePositives, form, revoke } = useWatchdogSuppressionsPage();
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t('adminWatchdog.triage.suppressions.title')}</h2>
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.triage.suppressions.description')}
        </p>
        <p className="border-border bg-muted rounded-md border p-3 text-sm font-medium">
          {t('adminWatchdog.triage.suppressions.neverHides')}
        </p>
        <WatchdogSuppressionForm form={form} disabled={!canManage} t={t} />
        <WatchdogSuppressionList rules={rules} onRevoke={revoke.ask} disabled={!canManage} t={t} />
      </section>
      <WatchdogFalsePositives report={falsePositives} t={t} />
      <ConfirmDialog
        open={revoke.pending !== null}
        onOpenChange={(open) => {
          if (!open) {
            revoke.cancel();
          }
        }}
        title={t('adminWatchdog.triage.suppressions.revokeTitle')}
        description={t('adminWatchdog.triage.suppressions.revokeDescription', {
          kind: revoke.pending?.kind ?? '',
        })}
        confirmLabel={t('adminWatchdog.triage.suppressions.revoke')}
        cancelLabel={t('common.cancel')}
        onConfirm={revoke.confirm}
        isConfirming={revoke.isRevoking}
      />
    </div>
  );
}
