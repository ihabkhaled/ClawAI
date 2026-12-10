import type { ReactElement } from 'react';

import type { WatchdogDashboardFunnelProps } from '@/types/watchdog-dashboard.types';
import { buildWatchdogFunnelSteps } from '@/utilities/watchdog-dashboard.utility';

/** Attack requests, then where they stopped. Every bar has its number and share written out. */
export function WatchdogDashboardFunnel({ funnel, t }: WatchdogDashboardFunnelProps): ReactElement {
  const title = t('adminWatchdog.dashboard.funnel.title');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.dashboard.funnel.description')}
      </p>
      <ol className="flex flex-col gap-2">
        {buildWatchdogFunnelSteps(funnel).map((step) => (
          <li key={step.key} data-testid={`watchdog-dashboard-funnel-${step.key}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
              <span className="font-medium">{t(`adminWatchdog.dashboard.funnel.${step.key}`)}</span>
              <span className="tabular-nums">
                {step.count}{' '}
                <span className="text-muted-foreground text-xs">
                  {t('adminWatchdog.dashboard.funnel.share', { percent: step.percent })}
                </span>
              </span>
            </div>
            <div aria-hidden="true" className="bg-muted h-2 w-full overflow-hidden rounded-full">
              <div className="bg-primary h-full" style={{ width: `${step.percent}%` }} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
