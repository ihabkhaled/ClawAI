'use client';

import type { ReactElement } from 'react';

import { WatchdogAlertsList } from '@/components/admin/watchdog/watchdog-alerts-list';
import { WatchdogCampaignViewSwitch } from '@/components/admin/watchdog/watchdog-campaign-view-switch';
import { WatchdogSavedFilters } from '@/components/admin/watchdog/watchdog-saved-filters';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogAlertsPage } from '@/hooks/admin/use-watchdog-alerts-page';

/** `/admin/security/watchdog/alerts` */
export default function AdminSecurityWatchdogAlertsPage(): ReactElement {
  const { t, alerts, noiseView } = useWatchdogAlertsPage();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <WatchdogCampaignViewSwitch view={noiseView} t={t} />
      <WatchdogSavedFilters kind={WatchdogTableKind.ALERTS} t={t} />
      <WatchdogAlertsList view={alerts} t={t} />
    </div>
  );
}
