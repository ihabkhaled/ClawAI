'use client';

import type { ReactElement } from 'react';

import { WatchdogEventsTable } from '@/components/admin/watchdog/watchdog-events-table';
import { WatchdogSavedFilters } from '@/components/admin/watchdog/watchdog-saved-filters';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogEventsPage } from '@/hooks/admin/use-watchdog-events-page';

/** `/admin/security/watchdog/events` */
export default function AdminSecurityWatchdogEventsPage(): ReactElement {
  const { t, events } = useWatchdogEventsPage();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <WatchdogSavedFilters kind={WatchdogTableKind.EVENTS} t={t} />
      <WatchdogEventsTable view={events} t={t} />
    </div>
  );
}
