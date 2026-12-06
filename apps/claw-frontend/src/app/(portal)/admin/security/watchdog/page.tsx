'use client';

import { AlertTriangle, History, ShieldCheck } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogActionRow } from '@/components/admin/watchdog/watchdog-action-row';
import { WatchdogAlertRow } from '@/components/admin/watchdog/watchdog-alert-row';
import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { WatchdogHeartbeatsSection } from '@/components/admin/watchdog/watchdog-heartbeats-section';
import { WatchdogInsightsPanel } from '@/components/admin/watchdog/watchdog-insights-panel';
import { WatchdogNotMonitoringNotice } from '@/components/admin/watchdog/watchdog-not-monitoring-notice';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { useAdminSecurityWatchdogPage } from '@/hooks/admin/use-admin-security-watchdog-page';
import { getWatchdogNotMonitoringRows } from '@/utilities/watchdog-heartbeat.utility';

/**
 * `/admin/security/watchdog` — the operator surface for apps/claw-security-watchdog. Three independent
 * sections, each with its own loading/empty/error state, so a `GET /admin/watchdog/heartbeats` or
 * `/actions` that does not exist yet (see the repository's note) never blanks the alerts list beside it.
 */
export default function AdminSecurityWatchdogPage(): ReactElement {
  const page = useAdminSecurityWatchdogPage();
  const { t } = page;

  const loadFailure = (
    failedKey: string,
    error: { messageKey: string; detail: string } | null,
  ): { title: string; description?: string } => ({
    title: error === null ? t(failedKey) : t(error.messageKey),
    description:
      error === null ? undefined : t('adminWatchdog.errors.detail', { detail: error.detail }),
  });

  const notMonitoring = getWatchdogNotMonitoringRows(page.heartbeats.rows);
  const monitoringUnverified = page.heartbeats.isLoading || page.heartbeats.isError;

  const showNotice = !monitoringUnverified && notMonitoring.length > 0;

  let alertsContent: ReactElement | null;
  if (page.alerts.isLoading) {
    alertsContent = <LoadingSpinner label={t('adminWatchdog.alerts.loading')} />;
  } else if (page.alerts.isError) {
    const failure = loadFailure('adminWatchdog.alerts.loadFailed', page.alerts.error);
    alertsContent = (
      <EmptyState
        icon={AlertTriangle}
        title={failure.title}
        description={failure.description}
        action={
          <Button variant="outline" onClick={page.alerts.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (page.alerts.alerts.length === 0 && showNotice) {
    alertsContent = null;
  } else if (page.alerts.alerts.length === 0) {
    alertsContent = (
      <EmptyState
        icon={ShieldCheck}
        title={t('adminWatchdog.alerts.empty')}
        description={t(
          monitoringUnverified
            ? 'adminWatchdog.alerts.emptyUnverified'
            : 'adminWatchdog.alerts.emptyDescription',
        )}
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
    const failure = loadFailure('adminWatchdog.actions.loadFailed', page.actions.error);
    actionsContent = (
      <EmptyState
        icon={AlertTriangle}
        title={failure.title}
        description={failure.description}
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
        <WatchdogHeartbeatsSection
          heartbeats={page.heartbeats}
          view={page.explorer.heartbeatView}
          history={page.explorer.history}
          t={t}
        />
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-alerts-heading">
        <h2 id="watchdog-alerts-heading" className="text-lg font-semibold">
          {t('adminWatchdog.sections.alerts')}
        </h2>
        {showNotice && !page.alerts.isLoading && !page.alerts.isError ? (
          <WatchdogNotMonitoringNotice
            rows={notMonitoring}
            hasAlerts={page.alerts.alerts.length > 0}
            t={t}
          />
        ) : null}
        {alertsContent}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-events-heading">
        <h2 id="watchdog-events-heading" className="text-lg font-semibold">
          {t('adminWatchdog.explorer.sections.events')}
        </h2>
        <WatchdogEventsTable view={page.explorer.events} t={t} />
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="watchdog-insights-heading">
        <h2 id="watchdog-insights-heading" className="sr-only">
          {t('adminWatchdog.explorer.insights.title')}
        </h2>
        <WatchdogInsightsPanel insights={page.explorer.insights} t={t} />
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
