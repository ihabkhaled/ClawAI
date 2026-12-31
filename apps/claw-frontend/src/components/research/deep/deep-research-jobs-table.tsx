import { Telescope } from 'lucide-react';
import Link from 'next/link';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/common/data-table';
import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { DeepResearchCancelDialog } from '@/components/research/deep/deep-research-cancel-dialog';
import { DeepResearchJobRowActions } from '@/components/research/deep/deep-research-job-row-actions';
import { DeepResearchJobsToolbar } from '@/components/research/deep/deep-research-jobs-toolbar';
import { DeepResearchStatusBadge } from '@/components/research/deep/deep-research-status-badge';
import { Pagination } from '@/components/ui/pagination';
import {
  DEEP_RESEARCH_BILLING_LABEL_KEYS,
  DEEP_RESEARCH_ORIGIN_LABEL_KEYS,
  DEEP_RESEARCH_PAGE_SIZES,
} from '@/constants/deep-research-jobs.constants';
import { ROUTES } from '@/constants/routes.constants';
import type {
  DeepResearchJobsTableProps,
  DeepResearchListedJob,
} from '@/types/deep-research-jobs.types';
import { deepJobDurationMs } from '@/utilities/deep-research-jobs.utility';
import { formatDuration } from '@/utilities/format-duration.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * The user's jobs: search, filters, the table, paging and the cancel and delete confirmations. A page that
 * is loading, empty (no jobs, or no match) or failed says so; the previous page stays while the
 * next one loads.
 */
export function DeepResearchJobsTable({
  t,
  locale,
  list,
  actions,
}: DeepResearchJobsTableProps): React.ReactElement {
  const { controls, result } = list;
  const jobs = result?.data ?? [];
  const meta = result?.meta;
  const columns: DataTableColumn<DeepResearchListedJob>[] = [
    {
      key: 'title',
      header: t('deepResearchJobs.columns.title'),
      className: 'min-w-48 max-w-md',
      render: (job) => (
        <Link
          href={`${ROUTES.DEEP_RESEARCH}/${encodeURIComponent(job.id)}`}
          dir={resolveTextDirection(job.title)}
          className="text-start font-medium break-words hover:underline"
        >
          {job.title}
        </Link>
      ),
    },
    {
      key: 'status',
      header: t('deepResearchJobs.columns.status'),
      render: (job) => (
        <DeepResearchStatusBadge
          t={t}
          status={job.status}
          cancelRequested={job.cancelRequested}
          testId={`deep-job-${job.id}-status`}
        />
      ),
    },
    {
      key: 'started',
      header: t('deepResearchJobs.columns.started'),
      render: (job) => (
        <time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString(locale)}</time>
      ),
    },
    {
      key: 'duration',
      header: t('deepResearchJobs.columns.duration'),
      render: (job) => formatDuration(deepJobDurationMs(job), locale),
    },
    {
      key: 'sources',
      header: t('deepResearchJobs.columns.sources'),
      render: (job) =>
        t('deepResearchJobs.sourcesCell', { read: job.pagesRead, found: job.sourcesFound }),
    },
    {
      key: 'origin',
      header: t('deepResearchJobs.columns.origin'),
      render: (job) => t(DEEP_RESEARCH_ORIGIN_LABEL_KEYS[job.origin]),
    },
    {
      key: 'billing',
      header: t('deepResearchJobs.columns.billing'),
      render: (job) => t(DEEP_RESEARCH_BILLING_LABEL_KEYS[job.billing]),
    },
    {
      key: 'actions',
      header: t('deepResearchJobs.columns.actions'),
      render: (job) => <DeepResearchJobRowActions t={t} job={job} actions={actions} />,
    },
  ];
  const nothingYet = !list.isLoading && !list.isError && meta?.total === 0;
  const noMatch = nothingYet && (controls.query.q !== '' || controls.hasActiveFilters);

  return (
    <section
      className="flex flex-col gap-3"
      aria-labelledby="deep-jobs-title"
      data-testid="deep-jobs"
    >
      <h2 id="deep-jobs-title" className="text-lg font-semibold">
        {t('deepResearchJobs.title')}
      </h2>
      <DeepResearchJobsToolbar t={t} controls={controls} />
      {actions.errorKey === null ? null : (
        <p role="alert" className="text-destructive text-sm" data-testid="deep-jobs-action-error">
          {t(actions.errorKey)}
        </p>
      )}
      {list.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {list.isError && result === null ? (
        <ErrorState
          title={t('deepResearchJobs.errors.load')}
          onRetry={list.refetch}
          retryLabel={t('common.retry')}
        />
      ) : null}
      {nothingYet ? (
        <EmptyState
          icon={Telescope}
          title={t(noMatch ? 'deepResearchJobs.noMatchTitle' : 'deepResearchJobs.emptyTitle')}
          description={t(
            noMatch ? 'deepResearchJobs.noMatchDescription' : 'deepResearchJobs.emptyDescription',
          )}
        />
      ) : null}
      {jobs.length > 0 ? (
        <div aria-busy={list.isFetching} data-testid="deep-jobs-table">
          <DataTable
            columns={columns}
            data={jobs}
            keyExtractor={(job) => job.id}
            mobileTitleKey="title"
            caption={t('deepResearchJobs.caption')}
          />
        </div>
      ) : null}
      {meta !== undefined && meta.total > 0 ? (
        <Pagination
          page={meta.page}
          pageSize={meta.limit}
          totalPages={meta.totalPages}
          totalItems={meta.total}
          pageSizeOptions={DEEP_RESEARCH_PAGE_SIZES}
          onPageChange={controls.setPage}
          onPageSizeChange={controls.setLimit}
          t={t}
        />
      ) : null}
      {actions.pendingCancel === null ? null : (
        <DeepResearchCancelDialog
          t={t}
          jobId={actions.pendingCancel.id}
          money={actions.pendingCancel.money}
          onClose={actions.dismissCancel}
        />
      )}
      <ConfirmDialog
        open={actions.pendingDelete !== null}
        onOpenChange={(open) => (open ? undefined : actions.dismissDelete())}
        title={t('deepResearchJobs.delete.title')}
        description={t('deepResearchJobs.delete.body', {
          title: actions.pendingDelete?.title ?? '',
        })}
        confirmLabel={t('deepResearchJobs.actions.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={actions.confirmDelete}
        isConfirming={actions.deletingId !== null}
      />
    </section>
  );
}
