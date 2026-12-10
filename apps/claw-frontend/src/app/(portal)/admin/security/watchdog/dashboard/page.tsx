'use client';

import type { ReactElement } from 'react';

import { WatchdogDashboardPanel } from '@/components/admin/watchdog/watchdog-dashboard-panel';
import { useWatchdogDashboardPage } from '@/hooks/admin/use-watchdog-dashboard-page';

/** `/admin/security/watchdog/dashboard` */
export default function AdminSecurityWatchdogDashboardPage(): ReactElement {
  const { t, dashboard } = useWatchdogDashboardPage();
  return <WatchdogDashboardPanel dashboard={dashboard} t={t} />;
}
