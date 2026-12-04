import { Clapperboard } from 'lucide-react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { Button } from '@/components/ui/button';
import type { HighlightJobListProps } from '@/types/highlight-component.types';

/** The user's jobs: loading, error, empty, rows, show more and the delete confirmation. */
export function HighlightJobList({ page }: HighlightJobListProps): React.ReactElement {
  const { history, deletion, t, locale } = page;
  if (history.isLoading) {
    return <LoadingSpinner label={t('highlights.list.loading')} />;
  }
  if (history.isError && history.jobs.length === 0) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-destructive text-sm">{t('highlights.list.error')}</p>
        <Button variant="outline" size="sm" onClick={history.retry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  if (history.jobs.length === 0) {
    return (
      <EmptyState
        icon={Clapperboard}
        title={t('highlights.list.empty')}
        description={t('highlights.list.emptyDescription')}
      />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-1 gap-3">
        {history.jobs.map((job) => (
          <HighlightJobRow
            key={job.id}
            job={job}
            t={t}
            locale={locale}
            canRetry={page.access.canCreate}
            onDelete={deletion.ask}
          />
        ))}
      </ul>
      {history.hasMore ? (
        <Button
          variant="outline"
          className="self-center"
          onClick={history.loadMore}
          isLoading={history.isLoadingMore}
        >
          {t('highlights.list.loadMore')}
        </Button>
      ) : null}
      <ConfirmDialog
        open={deletion.pendingId !== null}
        onOpenChange={(open) => (open ? undefined : deletion.dismiss())}
        title={t('highlights.list.deleteTitle')}
        description={t('highlights.list.deleteDescription')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={deletion.confirm}
        isConfirming={deletion.isDeleting}
      />
    </div>
  );
}
