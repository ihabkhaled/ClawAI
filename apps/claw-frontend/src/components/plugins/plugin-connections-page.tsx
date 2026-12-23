'use client';

import { AlertTriangle, Plug } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PLUGIN_CONNECTIONS_SKELETON_KEYS } from '@/constants/plugin-connections.constants';
import { PLUGINS_GRID_CLASSES } from '@/constants/plugins.constants';
import { EmptyStateVariant } from '@/enums/empty-state-variant.enum';
import { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import { PluginsNavTab } from '@/enums/plugins-nav-tab.enum';
import { usePluginConnectionsPage } from '@/hooks/plugins/use-plugin-connections-page';
import { categoryLabel } from '@/utilities/plugins.utility';

import { PluginConnectionCard } from './plugin-connection-card';
import { PluginConnectionsFilterBar } from './plugin-connections-filter-bar';
import { PluginsNav } from './plugins-nav';

/**
 * The connections page: every platform ClawAI can connect to, by category, with search, whether
 * it is connected and to which account, Connect and Disconnect, and what each tool may do.
 */
export function PluginConnectionsPage(): React.ReactElement {
  const page = usePluginConnectionsPage();
  const { t } = page;
  const showList = !page.isLoading && !page.isError;
  const filtered =
    page.filters.q.length > 0 ||
    page.filters.category.length > 0 ||
    page.filters.show === PluginConnectionsFilter.Connected;

  return (
    <div>
      <PageHeader
        title={t('pluginConnect.connections.title')}
        description={t('pluginConnect.connections.description')}
      />
      <PluginsNav active={PluginsNavTab.Connections} t={t} />
      <PluginConnectionsFilterBar
        filters={page.filters}
        categories={page.categories}
        searchDraft={page.searchDraft}
        onSearch={page.setSearchDraft}
        onCategory={page.setCategory}
        onShow={page.setShow}
        t={t}
      />

      {page.isLoading ? (
        <div
          className={PLUGINS_GRID_CLASSES}
          role="status"
          aria-label={t('pluginConnect.connections.loading')}
        >
          {PLUGIN_CONNECTIONS_SKELETON_KEYS.map((key) => (
            <Skeleton key={key} className="min-h-36 w-full rounded-xl" />
          ))}
        </div>
      ) : null}

      {page.isError ? (
        <EmptyState
          icon={AlertTriangle}
          title={t('pluginConnect.connections.errorTitle')}
          description={t('pluginConnect.connections.errorDescription')}
          variant={EmptyStateVariant.Compact}
          action={
            <Button variant="outline" size="sm" onClick={page.retry}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}

      {showList && page.groups.length === 0 ? (
        <EmptyState
          icon={Plug}
          title={
            filtered
              ? t('pluginConnect.connections.emptyFilteredTitle')
              : t('pluginConnect.connections.emptyTitle')
          }
          description={
            filtered
              ? t('pluginConnect.connections.emptyFilteredDescription')
              : t('pluginConnect.connections.emptyDescription')
          }
          variant={EmptyStateVariant.Compact}
        />
      ) : null}

      {showList
        ? page.groups.map((group) => (
            <section
              key={group.category}
              aria-label={categoryLabel(t, group.category)}
              className="mb-8"
            >
              <h2 className="mb-3 text-sm font-semibold tracking-wide uppercase">
                {categoryLabel(t, group.category)}
              </h2>
              <ul className={PLUGINS_GRID_CLASSES}>
                {group.items.map((connection) => (
                  <li key={connection.slug} className="min-w-0">
                    <PluginConnectionCard connection={connection} isAdmin={page.isAdmin} t={t} />
                  </li>
                ))}
              </ul>
            </section>
          ))
        : null}
    </div>
  );
}
