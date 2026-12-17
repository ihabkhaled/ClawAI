'use client';

import { Pencil, ShieldCheck, Trash2 } from 'lucide-react';

import { DataTable, type DataTableColumn } from '@/components/common/data-table';
import { ResearchProviderRowActions } from '@/components/research/research-provider-row-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import type { ResearchProviderTableProps } from '@/types/research-provider-edit.types';
import type { SanitizedResearchProvider } from '@/types/research.types';

/** The provider list: search box, the shared responsive table, the shared pager. */
export function ResearchProviderTable({
  t,
  view,
  canWrite,
  isTestPending,
  isDeletePending,
  onTest,
  onEdit,
  onDelete,
}: ResearchProviderTableProps): React.ReactElement {
  const columns: DataTableColumn<SanitizedResearchProvider>[] = [
    { key: 'name', header: t('research.providers.col.name'), render: (p) => p.name },
    {
      key: 'kind',
      header: t('research.providers.col.kind'),
      render: (p) => <Badge variant="outline">{p.kind}</Badge>,
    },
    {
      key: 'baseUrl',
      header: t('research.providers.col.baseUrl'),
      className: 'break-all',
      render: (p) => <span dir="ltr">{p.baseUrl}</span>,
    },
    {
      key: 'status',
      header: t('research.providers.col.status'),
      render: (p) => <Badge variant={p.enabled ? 'default' : 'secondary'}>{p.status}</Badge>,
    },
    {
      key: 'secret',
      header: t('research.providers.col.secret'),
      render: (p) => (p.hasSecret ? t('research.providers.secretStored') : '—'),
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: t('research.providers.col.actions'),
            render: (p: SanitizedResearchProvider) => (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isTestPending}
                  onClick={() => onTest(p.id)}
                >
                  <ShieldCheck className="size-4" />
                  {t('research.providers.test')}
                </Button>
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
                <ResearchProviderRowActions provider={p} canWrite={canWrite} />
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
