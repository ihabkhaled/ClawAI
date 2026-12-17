import { ChevronLeft, ChevronRight } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DEEP_DASHBOARD_ALL_STATUSES,
  DEEP_DASHBOARD_PAGE_SIZES,
} from '@/constants/deep-research-dashboard.constants';
import { DeepDashboardJobStatus } from '@/enums/deep-research-dashboard.enum';
import type { UseDeepDashboardJobsResult } from '@/types/deep-research-dashboard.types';
import { deepDashboardJobColumns } from '@/utilities/deep-research-dashboard-columns.utility';
import { dashboardStatusLabel } from '@/utilities/deep-research-dashboard.utility';

/** Every user's jobs as metadata (no question, report or source), filtered and paged by the server. */
export function DeepDashboardJobs({
  jobs,
}: {
  jobs: UseDeepDashboardJobsResult;
}): React.ReactElement {
  const { t, locale, draft, meta } = jobs;
  const change = (patch: Partial<typeof draft>): void => jobs.setDraft({ ...draft, ...patch });
  return (
    <section aria-labelledby="deep-dashboard-jobs" className="flex flex-col gap-3">
      <h2 id="deep-dashboard-jobs" className="text-base font-semibold">
        {t('deepResearchDashboard.table.title')}
      </h2>
      <form
        className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(event) => {
          event.preventDefault();
          jobs.apply();
        }}
      >
        <Input
          value={draft.q}
          maxLength={64}
          aria-label={t('deepResearchDashboard.table.search')}
          placeholder={t('deepResearchDashboard.table.searchHint')}
          data-testid="deep-dashboard-search"
          onChange={(event) => change({ q: event.target.value })}
        />
        <Select
          value={draft.status ?? DEEP_DASHBOARD_ALL_STATUSES}
          onValueChange={(value) =>
            change({
              status:
                Object.values(DeepDashboardJobStatus).find((status) => status === value) ?? null,
            })
          }
        >
          <SelectTrigger
            aria-label={t('deepResearchDashboard.table.status')}
            data-testid="deep-dashboard-status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEEP_DASHBOARD_ALL_STATUSES}>
              {t('deepResearchDashboard.table.allStatuses')}
            </SelectItem>
            {Object.values(DeepDashboardJobStatus).map((status) => (
              <SelectItem key={status} value={status}>
                {dashboardStatusLabel(status, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={draft.plan}
          maxLength={64}
          aria-label={t('deepResearchDashboard.table.plan')}
          placeholder={t('deepResearchDashboard.table.planHint')}
          data-testid="deep-dashboard-plan"
          onChange={(event) => change({ plan: event.target.value })}
        />
        <Input
          type="date"
          value={draft.from}
          aria-label={t('deepResearchDashboard.table.from')}
          onChange={(event) => change({ from: event.target.value })}
        />
        <Input
          type="date"
          value={draft.to}
          aria-label={t('deepResearchDashboard.table.to')}
          onChange={(event) => change({ to: event.target.value })}
        />
        <div className="flex gap-2">
          <Button type="submit" size="sm" data-testid="deep-dashboard-apply">
            {t('deepResearchDashboard.table.apply')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={jobs.reset}>
            {t('deepResearchDashboard.table.reset')}
          </Button>
        </div>
      </form>
      {jobs.isLoading ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('deepResearchDashboard.loading')}
        </p>
      ) : null}
      {jobs.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('deepResearchDashboard.table.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={jobs.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {jobs.isLoading || (jobs.isError && meta === null) ? null : (
        <DataTable
          columns={deepDashboardJobColumns(t, locale)}
          data={jobs.rows}
          keyExtractor={(job) => job.id}
          emptyMessage={t('deepResearchDashboard.table.empty')}
        />
      )}
      {meta === null ? null : (
        <nav
          aria-label={t('pagination.label')}
          data-testid="deep-dashboard-pager"
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="text-muted-foreground flex items-center gap-2 text-sm">
            {t('pagination.rowsPerPage')}
            <Select
              value={String(jobs.pageSize)}
              onValueChange={(value) => jobs.setPageSize(Number(value))}
            >
              <SelectTrigger
                aria-label={t('pagination.rowsPerPage')}
                data-testid="deep-dashboard-page-size"
                className="w-20"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEEP_DASHBOARD_PAGE_SIZES.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {t('deepResearchDashboard.table.totalLine', { total: meta.total })}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              aria-label={t('pagination.previous')}
              data-testid="deep-dashboard-previous"
              disabled={meta.page <= 1 || jobs.isFetching}
              onClick={() => jobs.setPage(meta.page - 1)}
            >
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
            <span className="text-muted-foreground text-sm whitespace-nowrap" aria-live="polite">
              {t('deepResearchDashboard.table.pageOf', { page: meta.page, pages: meta.totalPages })}
            </span>
            <Button
              variant="outline"
              size="sm"
              aria-label={t('pagination.next')}
              data-testid="deep-dashboard-next"
              disabled={meta.page >= meta.totalPages || jobs.isFetching}
              onClick={() => jobs.setPage(meta.page + 1)}
            >
              <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}
