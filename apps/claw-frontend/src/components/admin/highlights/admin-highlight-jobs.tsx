import { AdminHighlightJobsPager } from '@/components/admin/highlights/admin-highlight-jobs-pager';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { DataTable } from '@/components/common/data-table';
import { Button } from '@/components/ui/button';
import type { AdminHighlightSectionProps } from '@/types/highlight-admin.types';
import { adminHighlightJobColumns } from '@/utilities/highlight-admin-columns.utility';

/** Every user's jobs, without titles or links, with an emergency stop. */
export function AdminHighlightJobs({ controller }: AdminHighlightSectionProps): React.ReactElement {
  const { t, locale, jobs } = controller;
  return (
    <section aria-labelledby="admin-highlight-jobs" className="flex flex-col gap-3">
      <h2 id="admin-highlight-jobs" className="text-base font-semibold">
        {t('highlights.admin.jobsTitle')}
      </h2>
      {jobs.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {jobs.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.admin.error')}</p>
          <Button variant="outline" size="sm" onClick={jobs.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {!jobs.isLoading && !jobs.isError ? (
        <DataTable
          columns={adminHighlightJobColumns(t, locale, jobs.askStop)}
          data={jobs.jobs}
          keyExtractor={(job) => job.id}
          emptyMessage={t('highlights.admin.jobsEmpty')}
        />
      ) : null}
      {!jobs.isLoading && (!jobs.isError || jobs.page > 1) ? (
        <AdminHighlightJobsPager jobs={jobs} t={t} />
      ) : null}
      <ConfirmDialog
        open={jobs.stopId !== null}
        onOpenChange={(open) => (open ? undefined : jobs.dismissStop())}
        title={t('highlights.admin.stopTitle')}
        description={t('highlights.admin.stopDescription')}
        confirmLabel={t('highlights.admin.stop')}
        cancelLabel={t('common.cancel')}
        onConfirm={jobs.confirmStop}
        isConfirming={jobs.isStopping}
      />
    </section>
  );
}
