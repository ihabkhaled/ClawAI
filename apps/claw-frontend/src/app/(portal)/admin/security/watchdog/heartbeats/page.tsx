'use client';

import type { ReactElement } from 'react';

import { WatchdogHeartbeatsSection } from '@/components/admin/watchdog/watchdog-heartbeats-section';
import { WatchdogRowFlaggingCard } from '@/components/admin/watchdog/watchdog-row-flagging-card';
import { useWatchdogHeartbeatsPage } from '@/hooks/admin/use-watchdog-heartbeats-page';
import { useWatchdogRowFlagging } from '@/hooks/admin/use-watchdog-row-flagging';

/** `/admin/security/watchdog/heartbeats` */
export default function AdminSecurityWatchdogHeartbeatsPage(): ReactElement {
  const { t, heartbeats, view, history } = useWatchdogHeartbeatsPage();
  const rowFlagging = useWatchdogRowFlagging();
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-heartbeats-heading">
      <h2 id="watchdog-heartbeats-heading" className="text-lg font-semibold">
        {t('adminWatchdog.sections.heartbeats')}
      </h2>
      <p className="text-muted-foreground text-sm">{t('adminWatchdog.heartbeats.description')}</p>
      <WatchdogHeartbeatsSection heartbeats={heartbeats} view={view} history={history} t={t} />
      <WatchdogRowFlaggingCard {...rowFlagging} t={t} />
    </section>
  );
}
