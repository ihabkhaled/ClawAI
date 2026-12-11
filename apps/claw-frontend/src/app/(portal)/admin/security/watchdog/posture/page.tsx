'use client';

import type { ReactElement } from 'react';

import { WatchdogDeployments } from '@/components/admin/watchdog/watchdog-deployments';
import { WatchdogExposurePanel } from '@/components/admin/watchdog/watchdog-exposure-panel';
import { WatchdogPostureScore } from '@/components/admin/watchdog/watchdog-posture-score';
import { WatchdogProbedCves } from '@/components/admin/watchdog/watchdog-probed-cves';
import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { WatchdogWatcherStatus } from '@/components/admin/watchdog/watchdog-watcher-status';
import { useWatchdogPosturePage } from '@/hooks/admin/use-watchdog-posture-page';

/** `/admin/security/watchdog/posture`: the monthly score and what the operations jobs found. */
export default function AdminSecurityWatchdogPosturePage(): ReactElement {
  const { t, postureQuery, posture, onSelectMonth, statusQuery, status } = useWatchdogPosturePage();
  const loading = t('adminWatchdog.operations.loading');
  const failed = t('adminWatchdog.operations.loadFailed');
  return (
    <div className="flex flex-col gap-5">
      <WatchdogQueryStateNotice
        state={postureQuery}
        loadingLabel={loading}
        failedLabel={failed}
        t={t}
      />
      {posture === null ? null : (
        <WatchdogPostureScore posture={posture} onSelectMonth={onSelectMonth} t={t} />
      )}
      <WatchdogQueryStateNotice
        state={statusQuery}
        loadingLabel={loading}
        failedLabel={failed}
        t={t}
      />
      {status === null ? null : (
        <>
          <WatchdogWatcherStatus watchers={status.watchers} t={t} />
          <WatchdogExposurePanel exposure={status.exposure} t={t} />
          <WatchdogProbedCves exploitWatch={status.exploitWatch} t={t} />
          <WatchdogDeployments deployments={status.deployments} t={t} />
        </>
      )}
    </div>
  );
}
