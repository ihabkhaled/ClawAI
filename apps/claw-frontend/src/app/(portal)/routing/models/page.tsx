'use client';

import { Database } from 'lucide-react';
import { useState, type ReactElement } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
// `PageHeader` accepts { title, description?, actions? } — icon goes in the
// header description, not as a prop.
import { RouterModelDetailDrawer } from '@/components/routing/router-model-detail-drawer';
import { RouterModelRow } from '@/components/routing/router-model-row';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ROUTER_LIFECYCLE_LABEL_KEYS } from '@/constants/code-label.constants';
import {
  ROUTER_MODELS_DEFAULT_FILTERS,
  ROUTER_MODELS_LIFECYCLE_OPTIONS,
  ROUTER_MODELS_PROVIDER_OPTIONS,
} from '@/constants/router-models-page.constants';
import { RouterModelsLifecycleFilter } from '@/enums/router-models-filter.enum';
import { useRouterModelsPage } from '@/hooks/routing/use-router-models-page';
import { useRouterProviderNames } from '@/hooks/routing/use-router-provider-names';
import { useTranslation } from '@/lib/i18n';
import { codeLabel } from '@/utilities/code-label.utility';
import { toRouterModelRowDisplay } from '@/utilities/router-models-display.utility';

export default function RouterModelsPage(): ReactElement {
  const { t } = useTranslation();
  const { models, meta, isLoading, isError, filters, setFilter } = useRouterModelsPage();
  const providerName = useRouterProviderNames();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <PageHeader title={t('routing.models.title')} description={t('routing.models.description')} />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="touch:basis-full min-w-0 flex-1">
              <Input
                placeholder={t('routing.models.searchPlaceholder')}
                value={filters.search}
                onChange={(e) => setFilter('search', e.target.value)}
              />
            </div>
            <Select value={filters.provider} onValueChange={(v) => setFilter('provider', v)}>
              <SelectTrigger className="w-full md:w-[180px]">
                <SelectValue placeholder={t('routing.models.filterByProvider')} />
              </SelectTrigger>
              <SelectContent>
                {ROUTER_MODELS_PROVIDER_OPTIONS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p === ROUTER_MODELS_DEFAULT_FILTERS.provider
                      ? t('codeLabels.registry.allProviders')
                      : providerName(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.lifecycle}
              onValueChange={(v) => setFilter('lifecycle', v as typeof filters.lifecycle)}
            >
              <SelectTrigger className="w-full md:w-[180px]">
                <SelectValue placeholder={t('routing.models.filterByLifecycle')} />
              </SelectTrigger>
              <SelectContent>
                {ROUTER_MODELS_LIFECYCLE_OPTIONS.map((l) => (
                  <SelectItem key={l} value={l}>
                    {l === RouterModelsLifecycleFilter.ALL
                      ? t('codeLabels.registry.allLifecycles')
                      : codeLabel(ROUTER_LIFECYCLE_LABEL_KEYS, l, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.isRouterOnly}
              onValueChange={(v) => setFilter('isRouterOnly', v as typeof filters.isRouterOnly)}
            >
              <SelectTrigger className="w-full md:w-[180px]">
                <SelectValue placeholder={t('routing.models.filterByRouterOnly')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t('routing.models.routerOnlyAll')}</SelectItem>
                <SelectItem value="false">{t('routing.models.routerOnlyExecution')}</SelectItem>
                <SelectItem value="true">{t('routing.models.routerOnlyRouter')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isLoading ? <LoadingSpinner /> : null}
          {!isLoading && isError ? (
            <EmptyState
              icon={Database}
              title={t('routing.models.loadFailedTitle')}
              description={t('routing.models.loadFailedDescription')}
            />
          ) : null}
          {!isLoading && !isError && models.length === 0 ? (
            <EmptyState
              icon={Database}
              title={t('routing.models.emptyTitle')}
              description={t('routing.models.emptyDescription')}
            />
          ) : null}
          {!isLoading && !isError && models.length > 0 ? (
            <div className="max-w-full">
              <table className="touch:block w-full border-collapse text-sm">
                <thead className="bg-muted/50 text-muted-foreground touch:hidden text-start text-xs tracking-wide uppercase">
                  <tr>
                    <th className="px-3 py-2">{t('routing.models.columnModelKey')}</th>
                    <th className="px-3 py-2">{t('routing.models.columnProvider')}</th>
                    <th className="px-3 py-2">{t('routing.models.columnLifecycle')}</th>
                    <th className="px-3 py-2">{t('routing.models.columnQuality')}</th>
                    <th className="px-3 py-2">{t('routing.models.columnCost')}</th>
                    <th className="px-3 py-2">{t('routing.models.columnLatency')}</th>
                    <th className="px-3 py-2">{t('routingPlayground.result.privacy')}</th>
                  </tr>
                </thead>
                <tbody className="touch:block touch:space-y-3">
                  {models.map((m) => (
                    <RouterModelRow
                      key={m.id}
                      row={toRouterModelRowDisplay(m)}
                      onSelect={setSelectedId}
                      providerName={providerName}
                    />
                  ))}
                </tbody>
              </table>
              {meta !== null ? (
                <p className="text-muted-foreground mt-3 text-xs">
                  {t('routing.models.totalAndPage', {
                    total: meta.total,
                    page: meta.page,
                    totalPages: meta.totalPages,
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <RouterModelDetailDrawer
        modelId={selectedId}
        onClose={() => setSelectedId(null)}
        providerName={providerName}
      />
    </div>
  );
}
