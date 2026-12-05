'use client';

import { AlertTriangle, History, ShieldCheck } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogActionRow } from '@/components/admin/watchdog/watchdog-action-row';
import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogHeartbeatStrip } from '@/components/admin/watchdog/watchdog-heartbeat-strip';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { useAdminSecurityWatchdogPage } from '@/hooks/admin/use-admin-security-watchdog-page';

/**
 * `/admin/security/watchdog` — the operator surface for apps/claw-security-watchdog. Three independent
 * sections, each with its own loading/empty/error state, so a `GET /admin/watchdog/heartbeats` or
 * `/actions` that does not exist yet (see the repository's note) never blanks the alerts list beside it.
 */
export default function AdminSecurityWatchdogPage(): ReactElement {
  const page = useAdminSecurityWatchdogPage();
  const { t } = page;

  let heartbeatsContent: ReactElement;
  if (page.heartbeats.isError) {
    heartbeatsContent = (
      <p role="alert" className="text-destructive text-sm">
        {t('adminWatchdog.heartbeats.loadFailed')}
      </p>
    );
  } else {
    heartbeatsContent = <WatchdogHeartbeatStrip rows={page.heartbeats.rows} t={t} />;
  }

  let alertsContent: ReactElement;
  if (page.alerts.isLoading) {
    alertsContent = <LoadingSpinner label={t('adminWatchdog.alerts.loading')} />;
  } else if (page.alerts.isError) {
    alertsContent = (
      <EmptyState
        icon={AlertTriangle}
        title={t('adminWatchdog.alerts.loadFailed')}
        action={
          <Button variant="outline" onClick={page.alerts.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (page.alerts.alerts.length === 0) {
    alertsContent = (
      <EmptyState
        icon={ShieldCheck}
        title={t('adminWatchdog.alerts.empty')}
        description={t('adminWatchdog.alerts.emptyDescription')}
      />
    );
  } else {
    alertsContent = (
      <ul className="flex flex-col gap-2">
        {page.alerts.alerts.map((alert) => (
          <WatchdogAlertRow
            key={alert.id}
            alert={alert}
            onAcknowledge={page.alerts.onAcknowledge}
            isAcknowledging={page.alerts.acknowledgingId === alert.id}
            disabled={!page.canAcknowledge}
            t={t}
          />
        ))}
      </ul>
    );
  }

  let actionsContent: ReactElement;
  if (page.actions.isLoading) {
    actionsContent = <LoadingSpinner label={t('adminWatchdog.actions.loading')} />;
  } else if (page.actions.isError) {
    actionsContent = (
      <EmptyState
        icon={AlertTriangle}
        title={t('adminWatchdog.actions.loadFailed')}
        action={
          <Button variant="outline" onClick={page.actions.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (page.actions.actions.length === 0) {
    actionsContent = (
      <EmptyState
        icon={History}
        title={t('adminWatchdog.actions.empty')}
        description={t('adminWatchdog.actions.emptyDescription')}
      />
    );
  } else {
    actionsContent = (
      <ul className="flex flex-col gap-2">
        {page.actions.actions.map((action) => (
          <WatchdogActionRow key={action.id} action={action} t={t} />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <PageHeader title={t('adminWatchdog.title')} description={t('adminWatchdog.description')} />

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-heartbeats-heading">
        <h2 id="watchdog-heartbeats-heading" className="text-lg font-semibold">
          {t('adminWatchdog.sections.heartbeats')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('adminWatchdog.heartbeats.description')}</p>
        {heartbeatsContent}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-alerts-heading">
        <h2 id="watchdog-alerts-heading" className="text-lg font-semibold">
          {t('adminWatchdog.sections.alerts')}
        </h2>
        {alertsContent}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-actions-heading">
        <h2 id="watchdog-actions-heading" className="text-lg font-semibold">
          {t('adminWatchdog.sections.actions')}
        </h2>
        {actionsContent}
      </section>
    </div>
  );
}
