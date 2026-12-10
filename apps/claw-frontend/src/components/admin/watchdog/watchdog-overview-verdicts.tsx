import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { WatchdogVerdictPill } from '@/components/admin/watchdog/watchdog-verdict-pill';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import { WATCHDOG_VERDICT_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import type { WatchdogOverviewSectionProps } from '@/types/watchdog-explorer.types';

/** Events of the last 24 hours per verdict; each tile opens the events filtered to it. */
export function WatchdogOverviewVerdicts({
  overview,
  t,
}: WatchdogOverviewSectionProps): ReactElement {
  const { verdicts } = overview;
  let body: ReactElement;
  if (verdicts.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.explorer.table.loading')} />;
  } else if (verdicts.isError && verdicts.items.length === 0) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={
          verdicts.error === null
            ? t('adminWatchdog.pages.overview.verdictsFailed')
            : t(verdicts.error.messageKey)
        }
        description={
          verdicts.error === null
            ? undefined
            : t('adminWatchdog.errors.detail', { detail: verdicts.error.detail })
        }
        action={
          <Button variant="outline" onClick={verdicts.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    body = (
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {verdicts.items.map((item) => (
          <li key={item.verdict}>
            <Link
              href={item.href}
              aria-label={t('adminWatchdog.pages.overview.verdictLink', {
                verdict: t(WATCHDOG_VERDICT_LABEL_KEYS[item.verdict]),
                count: item.count,
              })}
              className="border-border bg-card hover:bg-accent focus-visible:ring-ring flex h-full flex-col items-start gap-2 rounded-lg border p-3 focus-visible:ring-2 focus-visible:outline-none"
            >
              <WatchdogVerdictPill verdict={item.verdict} t={t} />{' '}
              <span className="text-2xl font-bold tabular-nums">{item.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-overview-verdicts">
      <h2 id="watchdog-overview-verdicts" className="text-lg font-semibold">
        {t('adminWatchdog.pages.overview.verdictsTitle')}
      </h2>
      {body}
    </section>
  );
}
