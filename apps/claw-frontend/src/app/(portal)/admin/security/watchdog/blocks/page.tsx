'use client';

import type { ReactElement } from 'react';

import { WatchdogBlockRow } from '@/components/admin/watchdog/watchdog-block-row';
import { WatchdogBlockStatus } from '@/components/admin/watchdog/watchdog-block-status';
import { WatchdogQueryStateNotice } from '@/components/admin/watchdog/watchdog-query-state';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { useWatchdogBlocksPage } from '@/hooks/admin/use-watchdog-blocks-page';

/** `/admin/security/watchdog/blocks` */
export default function AdminSecurityWatchdogBlocksPage(): ReactElement {
  const { t, canManage, overview, lists, setEnabled, isSaving, unblock } = useWatchdogBlocksPage();
  const loaded = !lists.isLoading && !lists.isError;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t('adminWatchdog.response.title')}</h2>
        <p className="text-muted-foreground text-sm">{t('adminWatchdog.response.description')}</p>
        <WatchdogQueryStateNotice
          state={overview}
          loadingLabel={t('adminWatchdog.response.loading')}
          failedLabel={t('adminWatchdog.response.loadFailed')}
          t={t}
        />
        {overview.data === null ? null : (
          <WatchdogBlockStatus
            overview={overview.data}
            onToggle={setEnabled}
            disabled={!canManage || isSaving}
            t={t}
          />
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('adminWatchdog.response.activeTitle')}</h3>
        <WatchdogQueryStateNotice
          state={lists}
          loadingLabel={t('adminWatchdog.response.loading')}
          failedLabel={t('adminWatchdog.response.loadFailed')}
          t={t}
        />
        {loaded && lists.data.active.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('adminWatchdog.response.activeEmpty')}</p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {lists.data.active.map((block) => (
            <WatchdogBlockRow
              key={block.id}
              block={block}
              onUnblock={unblock.ask}
              disabled={!canManage}
              t={t}
            />
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('adminWatchdog.response.historyTitle')}</h3>
        {loaded && lists.data.history.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('adminWatchdog.response.historyEmpty')}
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {lists.data.history.map((block) => (
            <WatchdogBlockRow
              key={block.id}
              block={block}
              onUnblock={unblock.ask}
              disabled={!canManage}
              t={t}
            />
          ))}
        </ul>
      </section>
      <ConfirmDialog
        open={unblock.pending !== null}
        onOpenChange={(open) => {
          if (!open) {
            unblock.cancel();
          }
        }}
        title={t('adminWatchdog.response.confirmTitle')}
        description={t('adminWatchdog.response.confirmDescription', {
          address: unblock.pending?.address ?? '',
        })}
        confirmLabel={t('adminWatchdog.response.unblock')}
        cancelLabel={t('common.cancel')}
        onConfirm={unblock.confirm}
        isConfirming={unblock.isRunning}
      />
    </div>
  );
}
