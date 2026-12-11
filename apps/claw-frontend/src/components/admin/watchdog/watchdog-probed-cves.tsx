import type { ReactElement } from 'react';

import { WATCHDOG_CVE_VERDICT_LABEL_KEYS } from '@/constants/watchdog-operations.constants';
import { WatchdogCveVerdict } from '@/enums/watchdog-cve-verdict.enum';
import { cn } from '@/lib/utils';
import type { WatchdogProbedCvesProps } from '@/types/watchdog-operations.types';
import { getWatchdogWordLabel } from '@/utilities/watchdog-operations.utility';

/** Published weaknesses seen being probed, and whether what we run has them. */
export function WatchdogProbedCves({ exploitWatch, t }: WatchdogProbedCvesProps): ReactElement {
  const title = t('adminWatchdog.operations.cves.heading');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      {exploitWatch === null ? (
        <p className="text-sm">{t('adminWatchdog.operations.cves.notYet')}</p>
      ) : (
        <>
          {exploitWatch.inventory.packages && exploitWatch.inventory.images ? null : (
            <p className="text-sm font-medium">{t('adminWatchdog.operations.cves.noInventory')}</p>
          )}
          {exploitWatch.rows.length === 0 ? (
            <p className="text-sm">{t('adminWatchdog.operations.cves.none')}</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {exploitWatch.rows.map((row) => (
              <li
                key={row.cve}
                className={cn(
                  'rounded-md border p-3',
                  row.verdict === WatchdogCveVerdict.AFFECTED
                    ? 'border-destructive'
                    : 'border-border',
                )}
              >
                <p className="text-sm font-medium break-words">
                  <span dir="ltr">{row.cve}</span>
                  {' · '}
                  {getWatchdogWordLabel(t, WATCHDOG_CVE_VERDICT_LABEL_KEYS, row.verdict)}
                </p>
                <p dir="auto" className="text-muted-foreground text-xs break-words">
                  {row.product ?? row.probeName}
                </p>
                <p className="text-muted-foreground text-xs">
                  {t('adminWatchdog.operations.cves.requests', {
                    requests: row.requests,
                    served: row.served,
                  })}
                </p>
                {row.running === null ? null : (
                  <p className="text-muted-foreground text-xs break-all">
                    {t('adminWatchdog.operations.cves.running', { version: row.running })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
