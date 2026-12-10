'use client';

import type { ReactElement } from 'react';

import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { WatchdogTriageNotes } from '@/components/admin/watchdog/watchdog-triage-notes';
import { WatchdogTriageResolve } from '@/components/admin/watchdog/watchdog-triage-resolve';
import { WatchdogTriageSnooze } from '@/components/admin/watchdog/watchdog-triage-snooze';
import { useWatchdogAlertTriage } from '@/hooks/admin/use-watchdog-alert-triage';
import type { WatchdogAlertTriageProps } from '@/types/watchdog-triage.types';

/** Notes, snooze and resolution of one expanded alert. Every stored value is shown as plain text. */
export function WatchdogAlertTriage({ alertId, t }: WatchdogAlertTriageProps): ReactElement {
  const triage = useWatchdogAlertTriage(alertId);
  const disabled = !triage.canTriage;
  return (
    <section
      aria-label={t('adminWatchdog.triage.title')}
      className="border-border flex min-w-0 flex-col gap-3 border-t pt-3"
      data-testid="watchdog-alert-triage"
    >
      <h3 className="text-sm font-semibold">{t('adminWatchdog.triage.title')}</h3>
      <WatchdogQueryStateNotice
        state={triage}
        loadingLabel={t('adminWatchdog.triage.loading')}
        failedLabel={t('adminWatchdog.triage.loadFailed')}
        t={t}
      />
      {triage.data === null ? null : (
        <>
          <WatchdogTriageNotes
            notes={triage.data.notes}
            note={triage.note}
            disabled={disabled}
            t={t}
          />
          <WatchdogTriageSnooze
            snoozedUntil={triage.data.snoozedUntil}
            snooze={triage.snooze}
            disabled={disabled}
            t={t}
          />
          <WatchdogTriageResolve
            record={triage.data.resolution}
            resolve={triage.resolve}
            disabled={disabled}
            t={t}
          />
        </>
      )}
    </section>
  );
}
