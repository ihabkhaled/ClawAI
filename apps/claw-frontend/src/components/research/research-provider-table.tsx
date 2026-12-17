'use client';

import { Pencil, Trash2 } from 'lucide-react';

import { DataTable, type DataTableColumn } from '@/components/common/data-table';
import { ResearchProviderEnableSwitch } from '@/components/research/research-provider-enable-switch';
import { ResearchProviderRowActions } from '@/components/research/research-provider-row-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import type { ResearchProviderTableProps } from '@/types/research-provider-edit.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import {
  formatCallCost,
  providerIsDeepOnly,
  researchProviderKindName,
  researchProviderStatusName,
  researchVendorName,
  templateOf,
} from '@/utilities/research-provider-admin.utility';

/** The provider list: search box, the shared responsive table, the shared pager. */
export function ResearchProviderTable({
  t,
  view,
  canWrite,
  isDeletePending,
  templates,
  onEdit,
  onDelete,
}: ResearchProviderTableProps): React.ReactElement {
  const columns: DataTableColumn<SanitizedResearchProvider>[] = [
    {
      key: 'name',
      header: t('research.providers.col.name'),
      render: (p) => (
        <div className="flex flex-col gap-1">
          <span>{p.name}</span>
          <Badge variant="outline" className="w-fit">
            {researchProviderKindName(p.kind, t)}
          </Badge>
        </div>
      ),
    },
    {
      key: 'vendor',
      header: t('researchProviderTemplates.vendor'),
      render: (p) => (p.vendor ? researchVendorName(p.vendor, t) : '—'),
    },
    {
      key: 'state',
      header: t('researchProviderTemplates.colState'),
      render: (p) => (
        <div className="flex flex-col gap-1">
          <ResearchProviderEnableSwitch provider={p} canWrite={canWrite} />
          {p.status === ResearchProviderStatus.INVALID ? (
            <Badge variant="destructive" className="w-fit">
              {researchProviderStatusName(p.status, t)}
            </Badge>
          ) : null}
          {(p.creditExhaustedAt ?? null) !== null ? (
            <Badge variant="destructive" className="w-fit">
              {t('researchProviderTemplates.outOfCredit')}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      key: 'secret',
      header: t('researchProviderTemplates.colKey'),
      render: (p) => {
        if (p.hasSecret) {
          return <Badge variant="outline">{t('research.providers.secretStored')}</Badge>;
        }
        if (p.needsKey === true) {
          return <Badge variant="secondary">{t('researchProviderTemplates.needsKey')}</Badge>;
        }
        return '—';
      },
    },
    {
      key: 'scope',
      header: t('researchProviderTemplates.colScope'),
      render: (p) =>
        t(
          providerIsDeepOnly(p)
            ? 'researchProviderTemplates.scopeDeep'
            : 'researchProviderTemplates.scopeChat',
        ),
    },
    {
      key: 'cost',
      header: t('researchProviderTemplates.colCost'),
      render: (p) => <span dir="ltr">{formatCallCost(p.costMicroUsdPerCall)}</span>,
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: t('research.providers.col.actions'),
            render: (p: SanitizedResearchProvider) => (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => onEdit(p)}>
                  <Pencil className="size-4" />
                  {t('researchProviderEdit.edit')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isDeletePending}
                  aria-label={t('researchProviderEdit.delete')}
                  onClick={() => onDelete(p)}
                >
                  <Trash2 className="size-4" />
                </Button>
                <ResearchProviderRowActions
                  provider={p}
                  canWrite={canWrite}
                  engines={templateOf(p, templates)?.engines ?? []}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={view.query}
        onChange={(e) => view.setQuery(e.target.value)}
        placeholder={t('researchProviderEdit.searchPlaceholder')}
        aria-label={t('researchProviderEdit.search')}
        className="sm:max-w-sm"
      />
      <DataTable
        columns={columns}
        data={view.rows}
        keyExtractor={(p) => p.id}
        mobileTitleKey="name"
        emptyMessage={t('researchProviderEdit.noMatch')}
        caption={t('research.providers.title')}
      />
      {view.total > 0 ? (
        <Pagination
          page={view.page}
          pageSize={view.pageSize}
          totalPages={view.totalPages}
          totalItems={view.total}
          onPageChange={view.goToPage}
          onPageSizeChange={view.setPageSize}
          t={t}
        />
      ) : null}
    </div>
  );
}
