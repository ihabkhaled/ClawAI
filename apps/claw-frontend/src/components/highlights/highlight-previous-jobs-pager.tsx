import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HIGHLIGHT_PREVIOUS_JOB_PAGE_SIZES } from '@/constants/highlight.constants';
import type { HighlightPreviousJobsPagerProps } from '@/types/highlight-component.types';

/** Previous / next and rows per page. The list pages by cursor, so there is no total to jump within. */
export function HighlightPreviousJobsPager({
  previousJobs,
  t,
}: HighlightPreviousJobsPagerProps): React.ReactElement {
  return (
    <nav
      aria-label={t('pagination.label')}
      data-testid="highlight-previous-jobs-pager"
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="text-muted-foreground flex items-center gap-2 text-sm">
        <label className="whitespace-nowrap" htmlFor="highlight-previous-jobs-page-size">
          {t('pagination.rowsPerPage')}
        </label>
        <Select
          value={String(previousJobs.pageSize)}
          onValueChange={(value) => previousJobs.setPageSize(Number(value))}
        >
          <SelectTrigger
            id="highlight-previous-jobs-page-size"
            aria-label={t('pagination.rowsPerPage')}
            data-testid="highlight-previous-jobs-page-size"
            className="w-20"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HIGHLIGHT_PREVIOUS_JOB_PAGE_SIZES.map((size) => (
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
          data-testid="highlight-previous-jobs-previous"
          onClick={previousJobs.goPrevious}
          disabled={!previousJobs.hasPrevious || previousJobs.isFetching}
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Button>
        <span
          className="text-muted-foreground min-w-16 text-center text-sm whitespace-nowrap"
          aria-live="polite"
        >
          {t('highlights.list.pageNumber', { page: previousJobs.page })}
        </span>
        <Button
          variant="outline"
          size="sm"
          aria-label={t('pagination.next')}
          data-testid="highlight-previous-jobs-next"
          onClick={previousJobs.goNext}
          disabled={!previousJobs.hasNext || previousJobs.isFetching}
        >
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
