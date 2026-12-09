'use client';

import type { ReactElement } from 'react';

import { WatchdogAlertsList } from '@/components/admin/watchdog/watchdog-alerts-list';
import { useWatchdogAlertsPage } from '@/hooks/admin/use-watchdog-alerts-page';

/** `/admin/security/watchdog/alerts` */
export default function AdminSecurityWatchdogAlertsPage(): ReactElement {
  const { t, alerts } = useWatchdogAlertsPage();
  return <WatchdogAlertsList view={alerts} t={t} />;
}
