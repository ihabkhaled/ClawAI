import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ReactElement } from 'react';

import { WATCHDOG_WATCHER_NAME_LABEL_KEYS } from '@/constants/watchdog-operations.constants';
import { WatchdogWatcherState } from '@/enums/watchdog-watcher-state.enum';
import { cn } from '@/lib/utils';
import type { WatchdogWatcherStatusProps } from '@/types/watchdog-operations.types';
import { getWatchdogWordLabel } from '@/utilities/watchdog-operations.utility';

/** The one place that says whether everything is watching, and names what is not. */
export function WatchdogWatcherStatus({ watchers, t }: WatchdogWatcherStatusProps): ReactElement {
  const title = t('adminWatchdog.operations.watchers.heading');
  return (
    <section
      aria-label={title}
      data-testid="watchdog-watcher-status"
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-md border p-3',
        watchers.allReporting ? 'border-border' : 'border-destructive',
      )}
    >
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="flex items-start gap-2 text-sm font-medium">
        {watchers.allReporting ? (
          <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
        ) : (
          <AlertTriangle aria-hidden="true" className="text-destructive size-5 shrink-0" />
        )}
        {watchers.allReporting
          ? t('adminWatchdog.operations.watchers.allReporting', { total: watchers.total })
          : t('adminWatchdog.operations.watchers.someMissing', {
              reporting: watchers.reporting,
              total: watchers.total,
            })}
      </p>
      {watchers.problems.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {watchers.problems.map((problem) => (
            <li key={problem.name} className="text-sm break-words">
              <span className="font-medium">
                {getWatchdogWordLabel(t, WATCHDOG_WATCHER_NAME_LABEL_KEYS, problem.name)}
              </span>
              {': '}
              {problem.state === WatchdogWatcherState.SILENCED
                ? t('adminWatchdog.operations.watchers.silent')
                : t('adminWatchdog.operations.watchers.blind')}
              <span dir="auto" className="text-muted-foreground block text-xs">
                {problem.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
