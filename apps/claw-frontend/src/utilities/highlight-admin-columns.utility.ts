import type { HighlightAdminJobView } from '@claw/shared-types';
import { createElement } from 'react';

import { AdminHighlightFailureCell } from '@/components/admin/highlights/admin-highlight-failure-cell';
import { Button } from '@/components/ui/button';
import { HIGHLIGHT_CANCELLABLE_JOB_STATUSES } from '@/constants/highlight.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { DataTableColumn, TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import {
  formatHighlightDate,
  highlightEnumKey,
  highlightPlatformName,
} from '@/utilities/highlight-format.utility';

export function adminHighlightJobColumns(
  t: TranslateFunction,
  locale: string,
  onStop: (jobId: string) => void,
): DataTableColumn<HighlightAdminJobView>[] {
  return [
    {
      key: 'user',
      header: t('highlights.admin.columnUser'),
      render: (job) =>
        createElement('bdi', { className: 'font-mono text-xs break-all' }, job.userId),
    },
    {
      key: 'status',
      header: t('highlights.admin.columnStatus'),
      render: (job) => t(highlightEnumKey(HighlightEnumSection.JOB_STATUS, job.status)),
    },
    {
      key: 'failure',
      header: t('highlights.admin.columnFailure'),
      render: (job) => createElement(AdminHighlightFailureCell, { job, t }),
    },
    {
      key: 'platform',
      header: t('highlights.admin.columnPlatform'),
      render: (job) => highlightPlatformName(job.platform, t),
    },
    {
      key: 'progress',
      header: t('highlights.admin.columnProgress'),
      render: (job) => `${String(job.progressPercent)}%`,
    },
    {
      key: 'charged',
      header: t('highlights.admin.columnCharged'),
      render: (job) => formatMicroUsd(job.chargedMicroUsd, locale),
    },
    {
      key: 'created',
      header: t('highlights.admin.columnCreated'),
      render: (job) => formatHighlightDate(job.createdAt, locale),
    },
    {
      key: 'stop',
      header: t('highlights.admin.stop'),
      render: (job) =>
        HIGHLIGHT_CANCELLABLE_JOB_STATUSES.has(job.status)
          ? createElement(
              Button,
              { size: 'sm', variant: 'destructive', onClick: () => onStop(job.id) },
              t('highlights.admin.stop'),
            )
          : null,
    },
  ];
}
