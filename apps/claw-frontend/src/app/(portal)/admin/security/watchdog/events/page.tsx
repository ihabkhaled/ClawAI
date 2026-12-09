'use client';

import type { ReactElement } from 'react';

import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { useWatchdogEventsPage } from '@/hooks/admin/use-watchdog-events-page';

/** `/admin/security/watchdog/events` */
export default function AdminSecurityWatchdogEventsPage(): ReactElement {
  const { t, events } = useWatchdogEventsPage();
  return <WatchdogEventsTable view={events} t={t} />;
}
