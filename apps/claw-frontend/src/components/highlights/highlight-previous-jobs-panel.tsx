import { SearchX } from 'lucide-react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { HighlightJobRow } from '@/components/highlights/highlight-job-row';
import { HighlightPreviousJobsPager } from '@/components/highlights/highlight-previous-jobs-pager';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HIGHLIGHT_PREVIOUS_JOB_SEARCH_MAX_CHARS } from '@/constants/highlight.constants';
import type { HighlightPreviousJobsPanelProps } from '@/types/highlight-component.types';

/** The "Previous jobs" tab: a search box, one page of finished/failed/cancelled jobs, and its pager. */
export function HighlightPreviousJobsPanel({
  page,
}: HighlightPreviousJobsPanelProps): React.ReactElement {
  const { previousJobs, deletion, t, locale, access } = page;
  return (
    <div className="flex flex-col gap-3">
      <Input
        value={previousJobs.search}
        onChange={(event) => previousJobs.setSearch(event.target.value)}
        placeholder={t('highlights.list.searchPlaceholder')}
        aria-label={t('highlights.list.searchPlaceholder')}
        maxLength={HIGHLIGHT_PREVIOUS_JOB_SEARCH_MAX_CHARS}
        className="sm:max-w-sm"
        data-testid="highlight-previous-jobs-search"
      />
      {previousJobs.isLoading ? <LoadingSpinner label={t('highlights.list.loading')} /> : null}
      {previousJobs.isError && previousJobs.jobs.length === 0 ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-destructive text-sm">{t('highlights.list.error')}</p>
          <Button variant="outline" size="sm" onClick={previousJobs.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {!previousJobs.isLoading && !previousJobs.isError && previousJobs.jobs.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={t(
            previousJobs.search.trim() === ''
              ? 'highlights.list.previousEmpty'
              : 'highlights.list.searchEmpty',
          )}
          description={t(
            previousJobs.search.trim() === ''
              ? 'highlights.list.previousEmptyDescription'
              : 'highlights.list.searchEmptyDescription',
          )}
        />
      ) : null}
      {!previousJobs.isLoading && previousJobs.jobs.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3">
          {previousJobs.jobs.map((job) => (
            <HighlightJobRow
              key={job.id}
              job={job}
              t={t}
              locale={locale}
              canRetry={access.canCreate}
              onDelete={deletion.ask}
            />
          ))}
        </ul>
      ) : null}
      {!previousJobs.isLoading && (!previousJobs.isError || previousJobs.page > 1) ? (
        <HighlightPreviousJobsPager previousJobs={previousJobs} t={t} />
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
