import type { ReactElement } from 'react';

import { WatchdogAddressLink } from '@/components/admin/watchdog/watchdog-address-link';
import { WatchdogAlertActions } from '@/components/admin/watchdog/watchdog-alert-actions';
import { WatchdogAlertAi } from '@/components/admin/watchdog/watchdog-alert-ai';
import { WatchdogAlertContext } from '@/components/admin/watchdog/watchdog-alert-context';
import { WatchdogAlertEvidence } from '@/components/admin/watchdog/watchdog-alert-evidence';
import { WatchdogAlertGuidance } from '@/components/admin/watchdog/watchdog-alert-guidance';
import { WatchdogAlertRequest } from '@/components/admin/watchdog/watchdog-alert-request';
import { WatchdogAlertTimeline } from '@/components/admin/watchdog/watchdog-alert-timeline';
import { WatchdogAlertTriage } from '@/components/admin/watchdog/watchdog-alert-triage';
import { WatchdogCampaignPaths } from '@/components/admin/watchdog/watchdog-campaign-paths';
import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { WatchdogOwnWorkBadge } from '@/components/admin/watchdog/watchdog-own-work-badge';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import type { WatchdogAlertDetailProps } from '@/types/security-watchdog.types';
import { getWatchdogAlertHistoryFields } from '@/utilities/watchdog-alert-detail.utility';

/**
 * The expanded part of an alert; every value is shown as plain text. The history comes from the list
 * row, so it is there while the rest loads or when that request fails.
 */
export function WatchdogAlertDetail({
  alert,
  id,
  t,
  detail,
}: WatchdogAlertDetailProps): ReactElement {
  const data = detail?.data?.alert.id === alert.id ? detail.data : null;
  const source = data?.alert.source ?? alert.source ?? null;
  return (
    <div
      id={id}
      className="bg-muted flex min-w-0 flex-col gap-3 rounded-md p-2 text-xs"
      data-testid="watchdog-alert-detail"
    >
      {detail?.isLoading ? (
        <LoadingSpinner className="min-h-16" label={t('adminWatchdog.attack.detail.loading')} />
      ) : null}
      {detail?.isError && data === null ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p>
            {detail.error === null
              ? t('adminWatchdog.attack.detail.failed')
              : t(detail.error.messageKey)}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={detail.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      <WatchdogOwnWorkBadge actor={data?.alert.ownWorkActor ?? alert.ownWorkActor} t={t} />
      {data === null ? null : <WatchdogAlertRequest alert={alert} data={data} t={t} />}
      {source === null ? null : (
        <WatchdogAddressLink address={source} label={t('adminWatchdog.address.profile.open')} />
      )}
      <WatchdogCampaignPaths alert={data?.alert.campaign ? data.alert : alert} t={t} />
      <WatchdogDetailSection
        title={t('adminWatchdog.attack.detail.history')}
        fields={getWatchdogAlertHistoryFields(t, alert)}
      />
      <WatchdogAlertTimeline timeline={data?.timeline} t={t} />
      <WatchdogAlertEvidence logEvidence={data?.logEvidence} t={t} />
      {data === null || detail === undefined ? null : (
        <>
          <WatchdogAlertContext context={data.context} t={t} />
          <WatchdogAlertGuidance guidance={data.guidance} t={t} />
          <WatchdogAlertActions data={data} source={source} onCopy={detail.copy} t={t} />
        </>
      )}
      {detail === undefined ? null : <WatchdogAlertAi alertId={alert.id} t={t} />}
      {detail === undefined ? null : <WatchdogAlertTriage alertId={alert.id} t={t} />}
    </div>
  );
}
