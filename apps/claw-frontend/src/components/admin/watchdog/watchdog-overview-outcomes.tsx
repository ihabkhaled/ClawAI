import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { WATCHDOG_OUTCOME_GROUP_LABEL_KEYS } from '@/constants/watchdog-attack.constants';
import { WatchdogOutcomeGroup } from '@/enums/watchdog-outcome-group.enum';
import { cn } from '@/lib/utils';
import type { WatchdogOverviewSectionProps } from '@/types/watchdog-explorer.types';

/**
 * Did the attacks of the last 24 hours get anything? Refused and served are never added together.
 * The numbers come from the same request as the verdict counts, whose section owns the retry.
 */
export function WatchdogOverviewOutcomes({
  overview,
  t,
}: WatchdogOverviewSectionProps): ReactElement {
  const { outcomes } = overview;
  let body: ReactElement;
  if (outcomes.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.explorer.table.loading')} />;
  } else if (outcomes.isError && outcomes.items.length === 0) {
    body = <EmptyState icon={AlertTriangle} title={t('adminWatchdog.attack.overview.failed')} />;
  } else {
    body = (
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {outcomes.items.map((item) => {
          const label = t(WATCHDOG_OUTCOME_GROUP_LABEL_KEYS[item.group]);
          return (
            <li key={item.group}>
              <Link
                href={item.href}
                data-testid={`watchdog-outcome-${item.group}`}
                // A description, not a label: the name stays the visible words (WCAG 2.5.3).
                title={t('adminWatchdog.attack.overview.link', { label, count: item.count })}
                className={cn(
                  'border-border bg-card hover:bg-accent focus-visible:ring-ring flex h-full flex-col items-start gap-2 rounded-lg border p-3 focus-visible:ring-2 focus-visible:outline-none',
                  item.group !== WatchdogOutcomeGroup.REFUSED &&
                    item.count > 0 &&
                    'border-destructive border-2',
                )}
              >
                <span className="text-sm font-medium">{label}</span>
                <span className="text-2xl font-bold tabular-nums">{item.count}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-overview-outcomes">
      <div>
        <h2 id="watchdog-overview-outcomes" className="text-lg font-semibold">
          {t('adminWatchdog.attack.overview.title')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('adminWatchdog.attack.overview.note')}</p>
      </div>
      {body}
    </section>
  );
}
