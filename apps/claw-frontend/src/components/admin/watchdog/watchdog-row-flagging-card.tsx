import type { ReactElement } from 'react';

import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { Switch } from '@/components/ui/switch';
import type { WatchdogRowFlaggingCardProps } from '@/types/watchdog-row-flagging.types';

/** The on/off switch for flagging queries that name sensitive tables or columns. */
export function WatchdogRowFlaggingCard({
  state,
  setEnabled,
  isSaving,
  canManage,
  t,
}: WatchdogRowFlaggingCardProps): ReactElement {
  return (
    <div className="border-border bg-card flex flex-col gap-3 rounded-lg border p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span id="watchdog-row-flagging-label" className="min-w-0 font-medium">
          {t('adminWatchdog.rowFlagging.switchLabel')}
        </span>
        <Switch
          checked={state.data?.enabled ?? false}
          onCheckedChange={setEnabled}
          disabled={state.data === null || !canManage || isSaving}
          aria-labelledby="watchdog-row-flagging-label"
          aria-describedby="watchdog-row-flagging-description"
        />
      </div>
      <p id="watchdog-row-flagging-description" className="text-muted-foreground">
        {t('adminWatchdog.rowFlagging.description')}
      </p>
      <WatchdogQueryStateNotice
        state={state}
        loadingLabel={t('adminWatchdog.rowFlagging.loading')}
        failedLabel={t('adminWatchdog.rowFlagging.loadFailed')}
        t={t}
      />
    </div>
  );
}
