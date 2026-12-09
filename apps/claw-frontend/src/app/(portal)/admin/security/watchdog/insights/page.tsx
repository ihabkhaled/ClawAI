'use client';

import type { ReactElement } from 'react';

import { WatchdogInsightsPanel } from '@/components/admin/watchdog/watchdog-insights-panel';
import { useWatchdogInsightsPage } from '@/hooks/admin/use-watchdog-insights-page';

/** `/admin/security/watchdog/insights` */
export default function AdminSecurityWatchdogInsightsPage(): ReactElement {
  const { t, insights } = useWatchdogInsightsPage();
  return <WatchdogInsightsPanel insights={insights} t={t} />;
}
