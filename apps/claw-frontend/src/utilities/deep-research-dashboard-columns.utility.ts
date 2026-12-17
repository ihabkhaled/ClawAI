import { createElement } from 'react';

import type { DataTableColumn } from '@/types/component.types';
import type { DeepDashboardJobRow } from '@/types/deep-research-dashboard.types';
import type { TranslateFunction } from '@/types/i18n.types';
import {
  dashboardBillingLabel,
  dashboardOriginLabel,
  dashboardStatusLabel,
  formatDashboardDate,
} from '@/utilities/deep-research-dashboard.utility';
import { formatDuration } from '@/utilities/format-duration.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

const mono = (text: string) =>
  createElement('bdi', { className: 'font-mono text-xs break-all' }, text);

/** Metadata only: the server sends no question, report or source, so there is none to show. */
export function deepDashboardJobColumns(
  t: TranslateFunction,
  locale: string,
): DataTableColumn<DeepDashboardJobRow>[] {
  const p = 'deepResearchDashboard.table.columns';
  return [
    { key: 'job', header: t(`${p}.job`), render: (job) => mono(job.id) },
    { key: 'user', header: t(`${p}.user`), render: (job) => mono(job.userId) },
    {
      key: 'status',
      header: t(`${p}.status`),
      render: (job) =>
        job.removedByOwner
          ? `${dashboardStatusLabel(job.status, t)} (${t('deepResearchDashboard.table.removed')})`
          : dashboardStatusLabel(job.status, t),
    },
    { key: 'plan', header: t(`${p}.plan`), render: (job) => job.planSlug ?? '—' },
    {
      key: 'origin',
      header: t(`${p}.origin`),
      render: (job) => dashboardOriginLabel(job.origin, t),
    },
    {
      key: 'billing',
      header: t(`${p}.billing`),
      render: (job) => dashboardBillingLabel(job.billing, t),
    },
    {
      key: 'started',
      header: t(`${p}.started`),
      render: (job) => formatDashboardDate(job.createdAt, locale),
    },
    {
      key: 'duration',
      header: t(`${p}.duration`),
      render: (job) => formatDuration(job.activeMs, locale),
    },
    {
      key: 'pages',
      header: t(`${p}.pages`),
      render: (job) => `${String(job.pagesRead)} / ${String(job.pagesAttempted)}`,
    },
    {
      key: 'cost',
      header: t(`${p}.cost`),
      render: (job) => formatEstimatedUsd(job.costMicroUsd, locale),
    },
    {
      key: 'vendor',
      header: t(`${p}.vendor`),
      render: (job) => formatEstimatedUsd(job.vendorCostMicroUsd, locale),
    },
  ];
}
