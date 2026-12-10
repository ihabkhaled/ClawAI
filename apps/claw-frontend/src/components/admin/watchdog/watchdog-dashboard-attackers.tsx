import type { ReactElement } from 'react';

import { WatchdogDashboardAddress } from '@/components/admin/watchdog/watchdog-dashboard-address';
import { WatchdogDashboardOutcomeMix } from '@/components/admin/watchdog/watchdog-dashboard-outcome-mix';
import { DataTable } from '@/components/common/data-table';
import { Badge } from '@/components/ui/badge';
import type { WatchdogDashboardAttackersProps } from '@/types/watchdog-dashboard.types';
import { formatDateTimeSafe } from '@/utilities';

/** The addresses that sent the most attack requests, what they got and whether they are banned. */
export function WatchdogDashboardAttackers({
  attackers,
  t,
}: WatchdogDashboardAttackersProps): ReactElement {
  const title = t('adminWatchdog.dashboard.attackers.title');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.dashboard.attackers.description')}
      </p>
      <DataTable
        data={attackers}
        caption={title}
        keyExtractor={(row) => row.source}
        emptyMessage={t('adminWatchdog.dashboard.attackers.empty')}
        columns={[
          {
            key: 'source',
            header: t('adminWatchdog.dashboard.attackers.address'),
            render: (row) => <WatchdogDashboardAddress source={row.source} t={t} />,
          },
          {
            key: 'requests',
            header: t('adminWatchdog.dashboard.attackers.requests'),
            render: (row) => <span className="tabular-nums">{row.requests}</span>,
          },
          {
            key: 'outcomes',
            header: t('adminWatchdog.dashboard.attackers.outcomes'),
            render: (row) => <WatchdogDashboardOutcomeMix outcomes={row.outcomes} t={t} />,
          },
          {
            key: 'banned',
            header: t('adminWatchdog.dashboard.attackers.ban'),
            render: (row) => (
              <Badge
                variant={row.banned ? 'secondary' : 'warning'}
                title={t(`adminWatchdog.dashboard.help.${row.banned ? 'banned' : 'notBanned'}`)}
              >
                {t(`adminWatchdog.dashboard.attackers.${row.banned ? 'banned' : 'notBanned'}`)}
              </Badge>
            ),
          },
          {
            key: 'lastSeenAt',
            header: t('adminWatchdog.dashboard.attackers.lastSeen'),
            render: (row) => formatDateTimeSafe(row.lastSeenAt),
          },
        ]}
      />
    </section>
  );
}
