'use client';

import type { ReactElement } from 'react';

import { WatchdogOnCallList } from '@/components/admin/watchdog/watchdog-on-call-list';
import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { WatchdogWatcherStatus } from '@/components/admin/watchdog/watchdog-watcher-status';
import { useWatchdogOnCallPage } from '@/hooks/admin/use-watchdog-on-call-page';

/** `/admin/security/watchdog/on-call`: the phone view of what needs action. */
export default function AdminSecurityWatchdogOnCallPage(): ReactElement {
  const { t, query, data, acknowledgingId, onAcknowledge } = useWatchdogOnCallPage();
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <WatchdogQueryStateNotice
        state={query}
        loadingLabel={t('adminWatchdog.operations.loading')}
        failedLabel={t('adminWatchdog.operations.loadFailed')}
        t={t}
      />
      {data === null ? null : (
        <>
          <WatchdogWatcherStatus watchers={data.watchers} t={t} />
          <WatchdogOnCallList
            data={data}
            acknowledgingId={acknowledgingId}
            onAcknowledge={onAcknowledge}
            t={t}
          />
        </>
      )}
    </div>
  );
}
