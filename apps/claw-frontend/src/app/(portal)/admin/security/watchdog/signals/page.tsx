'use client';

import type { ReactElement } from 'react';

import { WatchdogSignalsPanel } from '@/components/admin/watchdog/watchdog-signals-panel';
import { useWatchdogSignalsPage } from '@/hooks/admin/use-watchdog-signals-page';

/** `/admin/security/watchdog/signals` */
export default function AdminSecurityWatchdogSignalsPage(): ReactElement {
  const { t, signals } = useWatchdogSignalsPage();
  return <WatchdogSignalsPanel signals={signals} t={t} />;
}
