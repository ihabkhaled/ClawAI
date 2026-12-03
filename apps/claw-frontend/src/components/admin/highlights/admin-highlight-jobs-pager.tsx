import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HIGHLIGHT_ADMIN_JOB_PAGE_SIZES } from '@/constants/highlight-admin.constants';
import type { AdminHighlightJobsPagerProps } from '@/types/highlight-admin.types';

/** Previous / next and rows per page. The list pages by cursor, so there is no total to jump within. */
export function AdminHighlightJobsPager({
  jobs,
  t,
}: AdminHighlightJobsPagerProps): React.ReactElement {
  return (
    <nav
      aria-label={t('pagination.label')}
      data-testid="admin-highlight-jobs-pager"
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="text-muted-foreground flex items-center gap-2 text-sm">
        <label className="whitespace-nowrap" htmlFor="admin-highlight-jobs-page-size">
          {t('pagination.rowsPerPage')}
        </label>
        <Select
          value={String(jobs.pageSize)}
          onValueChange={(value) => jobs.setPageSize(Number(value))}
        >
          <SelectTrigger
            id="admin-highlight-jobs-page-size"
            aria-label={t('pagination.rowsPerPage')}
            data-testid="admin-highlight-jobs-page-size"
            className="w-20"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HIGHLIGHT_ADMIN_JOB_PAGE_SIZES.map((size) => (
              <SelectItem key={size} value={String(size)}>
                {size}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label={t('pagination.previous')}
          data-testid="admin-highlight-jobs-previous"
          onClick={jobs.goPrevious}
          disabled={!jobs.hasPrevious || jobs.isFetching}
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Button>
        <span
          className="text-muted-foreground min-w-16 text-center text-sm whitespace-nowrap"
          aria-live="polite"
        >
          {t('highlights.admin.pageNumber', { page: jobs.page })}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label={t('pagination.next')}
          data-testid="admin-highlight-jobs-next"
          onClick={jobs.goNext}
          disabled={!jobs.hasNext || jobs.isFetching}
        >
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
