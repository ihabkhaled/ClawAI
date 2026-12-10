import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import type { WatchdogBulkAckBarProps } from '@/types/watchdog-triage.types';

/** Select every open alert on this page and acknowledge the selected ones in one request. */
export function WatchdogBulkAckBar({
  bulk,
  disabled,
  t,
}: WatchdogBulkAckBarProps): ReactElement | null {
  if (bulk.selectableCount === 0) {
    return null;
  }
  const count = bulk.selectedIds.length;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2" data-testid="watchdog-bulk-ack">
      <label className="touch:min-h-11 flex items-center gap-2 text-sm">
        <Checkbox checked={bulk.allSelected} onCheckedChange={bulk.toggleAll} disabled={disabled} />
        {t('adminWatchdog.triage.bulk.selectAll')}
      </label>
      {count === 0 ? null : (
        <>
          <span className="text-muted-foreground text-sm" aria-live="polite">
            {t('adminWatchdog.triage.bulk.selected', { count })}
          </span>
          <Button
            type="button"
            size="sm"
            className="touch:min-h-11 h-auto whitespace-normal"
            onClick={bulk.acknowledgeSelected}
            disabled={disabled || bulk.isPending}
            isLoading={bulk.isPending}
          >
            {t('adminWatchdog.triage.bulk.acknowledge')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="touch:min-h-11"
            onClick={bulk.clear}
          >
            {t('adminWatchdog.triage.bulk.clear')}
          </Button>
        </>
      )}
    </div>
  );
}
