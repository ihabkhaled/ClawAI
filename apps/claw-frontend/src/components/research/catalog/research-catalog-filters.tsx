import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  RESEARCH_CATALOG_ALL,
  RESEARCH_CATALOG_TYPES,
  RESEARCH_CATALOG_VERDICTS,
} from '@/constants/research-catalog.constants';
import { ResearchCatalogFilterValue } from '@/enums/research-catalog-filter-value.enum';
import { useResearchCatalogText } from '@/hooks/research/use-research-catalog-text';
import type {
  ResearchCatalogFilters,
  ResearchCatalogFiltersProps,
} from '@/types/research-catalog.types';

/** Search box plus country, type, last-probe and status filters. */
export function ResearchCatalogFilters({
  filters,
  onChange,
}: ResearchCatalogFiltersProps): React.ReactElement {
  const { text } = useResearchCatalogText();
  const fromSelect = (value: string): string => (value === RESEARCH_CATALOG_ALL ? '' : value);
  return (
    <div
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
      data-testid="research-catalog-filters"
    >
      <label className="flex flex-col gap-1 text-sm">
        {text.searchLabel}
        <Input
          value={filters.q}
          placeholder={text.searchPlaceholder}
          maxLength={120}
          onChange={(event) => onChange('q', event.target.value)}
          data-testid="research-catalog-search"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {text.countryLabel}
        <Input
          value={filters.country}
          placeholder={text.countryPlaceholder}
          maxLength={2}
          onChange={(event) => onChange('country', event.target.value.toUpperCase())}
          data-testid="research-catalog-country"
        />
      </label>
      <div className="flex flex-col gap-1 text-sm">
        {text.typeLabel}
        <Select
          value={
            filters.type === ResearchCatalogFilterValue.ALL ? RESEARCH_CATALOG_ALL : filters.type
          }
          onValueChange={(value) =>
            onChange('type', fromSelect(value) as ResearchCatalogFilters['type'])
          }
        >
          <SelectTrigger aria-label={text.typeLabel} data-testid="research-catalog-type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={RESEARCH_CATALOG_ALL}>{text.all}</SelectItem>
            {RESEARCH_CATALOG_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {text.types[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {text.verdictLabel}
        <Select
          value={
            filters.verdict === ResearchCatalogFilterValue.ALL
              ? RESEARCH_CATALOG_ALL
              : filters.verdict
          }
          onValueChange={(value) =>
            onChange('verdict', fromSelect(value) as ResearchCatalogFilters['verdict'])
          }
        >
          <SelectTrigger aria-label={text.verdictLabel} data-testid="research-catalog-verdict">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={RESEARCH_CATALOG_ALL}>{text.all}</SelectItem>
            <SelectItem value={ResearchCatalogFilterValue.UNPROBED}>{text.unprobed}</SelectItem>
            {RESEARCH_CATALOG_VERDICTS.map((verdict) => (
              <SelectItem key={verdict} value={verdict}>
                {text.verdicts[verdict]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {text.statusLabel}
        <Select
          value={
            filters.enabled === ResearchCatalogFilterValue.ALL
              ? RESEARCH_CATALOG_ALL
              : filters.enabled
          }
          onValueChange={(value) =>
            onChange('enabled', fromSelect(value) as ResearchCatalogFilters['enabled'])
          }
        >
          <SelectTrigger aria-label={text.statusLabel} data-testid="research-catalog-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={RESEARCH_CATALOG_ALL}>{text.all}</SelectItem>
            <SelectItem value={ResearchCatalogFilterValue.ON}>{text.statusOn}</SelectItem>
            <SelectItem value={ResearchCatalogFilterValue.OFF}>{text.statusOff}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
