'use client';

import { useState } from 'react';

import { ResearchCatalogFilters } from '@/components/research/catalog/research-catalog-filters';
import { ResearchCatalogFormDialog } from '@/components/research/catalog/research-catalog-form-dialog';
import { ResearchCatalogImportPanel } from '@/components/research/catalog/research-catalog-import-panel';
import { ResearchCatalogProbeRunPanel } from '@/components/research/catalog/research-catalog-probe-run-panel';
import { ResearchCatalogTable } from '@/components/research/catalog/research-catalog-table';
import { ResearchReadingBlockPanel } from '@/components/research/catalog/research-reading-block-panel';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { ResearchCatalogNoticeKind } from '@/enums/research-catalog-notice-kind.enum';
import { useResearchCatalog } from '@/hooks/research/use-research-catalog';
import { useResearchCatalogActions } from '@/hooks/research/use-research-catalog-actions';
import { useResearchCatalogForm } from '@/hooks/research/use-research-catalog-form';
import { useResearchCatalogText } from '@/hooks/research/use-research-catalog-text';
import { useTranslation } from '@/lib/i18n';

/** The source catalogue on `/research/platforms`. Closed by default: nothing is fetched until it is opened. */
export function ResearchCatalogSection(): React.ReactElement {
  const { t } = useTranslation();
  const { text, fill } = useResearchCatalogText();
  const [isOpen, setIsOpen] = useState(false);
  const list = useResearchCatalog(isOpen);
  const form = useResearchCatalogForm();
  const actions = useResearchCatalogActions();

  return (
    <section className="space-y-4" data-testid="research-catalog">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h3 className="text-lg font-semibold">{text.title}</h3>
          <p className="text-muted-foreground text-sm">{text.description}</p>
        </div>
        <div className="flex gap-2">
          {isOpen ? (
            <Button variant="outline" onClick={form.openCreate} data-testid="research-catalog-add">
              {text.add}
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() => setIsOpen((open) => !open)}
            aria-expanded={isOpen}
            data-testid="research-catalog-toggle"
          >
            {isOpen ? text.close : text.open}
          </Button>
        </div>
      </div>

      {isOpen ? (
        <>
          <ResearchCatalogFormDialog controller={form} />
          <ResearchCatalogProbeRunPanel />
          <ResearchCatalogImportPanel />
          <ResearchReadingBlockPanel />
          <ResearchCatalogFilters filters={list.filters} onChange={list.setFilter} />
          <p className="text-muted-foreground text-xs">{text.seededNote}</p>
          {actions.notice === null ? null : (
            <p
              role={actions.notice.kind === ResearchCatalogNoticeKind.FAILED ? 'alert' : 'status'}
              data-testid="research-catalog-notice"
              className="rounded border p-2 text-sm"
            >
              {actions.notice.text}
            </p>
          )}
          {list.isLoading ? <p className="text-sm">{text.loading}</p> : null}
          {list.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {text.loadFailed}
            </p>
          ) : null}
          {list.meta !== null && list.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm" data-testid="research-catalog-empty">
              {text.empty}
            </p>
          ) : null}
          {list.rows.length > 0 ? (
            <ResearchCatalogTable
              rows={list.rows}
              probingId={actions.probingId}
              onProbe={(source) => void actions.probe(source)}
              onEdit={form.openEdit}
              onToggle={(source) => void actions.toggle(source)}
            />
          ) : null}
          {list.meta === null ? null : (
            <>
              <p className="text-muted-foreground text-xs">
                {fill(text.total, { count: list.meta.total })}
              </p>
              <Pagination
                page={list.page}
                pageSize={list.pageSize}
                totalPages={list.meta.totalPages}
                totalItems={list.meta.total}
                onPageChange={list.goToPage}
                onPageSizeChange={list.setPageSize}
                t={t}
              />
            </>
          )}
        </>
      ) : null}
    </section>
  );
}
