import type { ReactElement } from 'react';

import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { WatchdogSuppressionRow } from '@/components/admin/watchdog/watchdog-suppression-row';
import type { WatchdogSuppressionListProps } from '@/types/watchdog-triage.types';

export function WatchdogSuppressionList({
  rules,
  onRevoke,
  disabled,
  t,
}: WatchdogSuppressionListProps): ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <WatchdogQueryStateNotice
        state={rules}
        loadingLabel={t('adminWatchdog.triage.suppressions.loading')}
        failedLabel={t('adminWatchdog.triage.suppressions.loadFailed')}
        t={t}
      />
      {!rules.isLoading && !rules.isError && rules.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.triage.suppressions.empty')}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {rules.items.map((rule) => (
          <WatchdogSuppressionRow
            key={rule.id}
            rule={rule}
            onRevoke={onRevoke}
            disabled={disabled}
            t={t}
          />
        ))}
      </ul>
    </div>
  );
}
