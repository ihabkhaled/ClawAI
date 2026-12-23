import { SearchBox } from '@/components/observability/explorer/search-box';
import { Button } from '@/components/ui/button';
import { PLUGIN_CHIP_CLASSES } from '@/constants/plugins.constants';
import { PluginConnectionsFilter } from '@/enums/plugin-connections-filter.enum';
import type { PluginConnectionsFilterBarProps } from '@/types/plugin-connections.types';
import { categoryLabel } from '@/utilities/plugins.utility';

/** Search, "connected only" and the categories present in the list. The chips wrap, nothing scrolls sideways. */
export function PluginConnectionsFilterBar({
  filters,
  categories,
  searchDraft,
  onSearch,
  onCategory,
  onShow,
  t,
}: PluginConnectionsFilterBarProps): React.ReactElement {
  const showOptions = [
    { key: PluginConnectionsFilter.All, label: t('pluginConnect.connections.showAll') },
    {
      key: PluginConnectionsFilter.Connected,
      label: t('pluginConnect.connections.showConnected'),
    },
  ];
  const categoryOptions = [
    { key: '', label: t('plugins.categories.all') },
    ...categories.map((key) => ({ key, label: categoryLabel(t, key) })),
  ];
  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox
          id="plugin-connections-search"
          label={t('pluginConnect.connections.searchLabel')}
          value={searchDraft}
          onChange={onSearch}
        />
        <div
          role="group"
          aria-label={t('pluginConnect.connections.showLabel')}
          className="flex gap-2"
        >
          {showOptions.map((option) => (
            <Button
              key={option.key}
              type="button"
              size="sm"
              variant={filters.show === option.key ? 'default' : 'outline'}
              aria-pressed={filters.show === option.key}
              className={PLUGIN_CHIP_CLASSES}
              onClick={() => {
                onShow(option.key);
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={t('plugins.categoryLabel')} className="flex flex-wrap gap-2">
        {categoryOptions.map((option) => (
          <Button
            key={option.key}
            type="button"
            size="sm"
            variant={filters.category === option.key ? 'default' : 'outline'}
            aria-pressed={filters.category === option.key}
            className={PLUGIN_CHIP_CLASSES}
            onClick={() => {
              onCategory(option.key);
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
