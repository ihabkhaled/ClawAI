import { ArrowDownUp, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DEEP_RESEARCH_ALL_VALUE,
  DEEP_RESEARCH_BILLING_LABEL_KEYS,
  DEEP_RESEARCH_FILTER_LANGUAGES,
  DEEP_RESEARCH_FILTER_STATUSES,
  DEEP_RESEARCH_ORIGIN_LABEL_KEYS,
  DEEP_RESEARCH_REPORT_FILTER_OPTIONS,
  DEEP_RESEARCH_SEARCH_MAX,
  DEEP_RESEARCH_SORT_OPTIONS,
  DEEP_RESEARCH_STATUS_LABEL_KEYS,
} from '@/constants/deep-research-jobs.constants';
import {
  DeepResearchJobBilling,
  DeepResearchJobOrigin,
  DeepResearchListSort,
} from '@/enums/deep-research-jobs.enum';
import type { DeepResearchJobsToolbarProps } from '@/types/deep-research-jobs.types';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/** Search, filters and sort of the jobs table. Every control is labelled and keyboard reachable. */
export function DeepResearchJobsToolbar({
  t,
  controls,
}: DeepResearchJobsToolbarProps): React.ReactElement {
  const { query } = controls;
  const defaultSort =
    query.q === '' ? DeepResearchListSort.CREATED_AT : DeepResearchListSort.RELEVANCE;
  const sortShown = query.sort === '' ? defaultSort : query.sort;
  const pick = (value: string): string => (value === DEEP_RESEARCH_ALL_VALUE ? '' : value);
  const shown = (value: string): string => (value === '' ? DEEP_RESEARCH_ALL_VALUE : value);
  return (
    <div className="flex flex-col gap-3" data-testid="deep-jobs-toolbar" role="search">
      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          type="search"
          name="deep-jobs-search"
          className="ps-9"
          maxLength={DEEP_RESEARCH_SEARCH_MAX}
          dir={textFieldDirection(controls.searchDraft)}
          value={controls.searchDraft}
          aria-label={t('deepResearchJobs.search.label')}
          placeholder={t('deepResearchJobs.search.placeholder')}
          data-testid="deep-jobs-search"
          onChange={(event) => controls.setSearchDraft(event.target.value)}
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          value={shown(query.status)}
          onValueChange={(v) => controls.setFilter('status', pick(v))}
        >
          <SelectTrigger
            aria-label={t('deepResearchJobs.filters.status')}
            data-testid="deep-filter-status"
          >
            <SelectValue placeholder={t('deepResearchJobs.filters.status')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEEP_RESEARCH_ALL_VALUE}>
              {t('deepResearchJobs.filters.statusAll')}
            </SelectItem>
            {DEEP_RESEARCH_FILTER_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(DEEP_RESEARCH_STATUS_LABEL_KEYS[status])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={shown(query.origin)}
          onValueChange={(v) => controls.setFilter('origin', pick(v))}
        >
          <SelectTrigger
            aria-label={t('deepResearchJobs.filters.origin')}
            data-testid="deep-filter-origin"
          >
            <SelectValue placeholder={t('deepResearchJobs.filters.origin')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEEP_RESEARCH_ALL_VALUE}>
              {t('deepResearchJobs.filters.originAll')}
            </SelectItem>
            {Object.values(DeepResearchJobOrigin).map((origin) => (
              <SelectItem key={origin} value={origin}>
                {t(DEEP_RESEARCH_ORIGIN_LABEL_KEYS[origin])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={shown(query.billing)}
          onValueChange={(v) => controls.setFilter('billing', pick(v))}
        >
          <SelectTrigger
            aria-label={t('deepResearchJobs.filters.billing')}
            data-testid="deep-filter-billing"
          >
            <SelectValue placeholder={t('deepResearchJobs.filters.billing')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEEP_RESEARCH_ALL_VALUE}>
              {t('deepResearchJobs.filters.billingAll')}
            </SelectItem>
            {Object.values(DeepResearchJobBilling).map((billing) => (
              <SelectItem key={billing} value={billing}>
                {t(DEEP_RESEARCH_BILLING_LABEL_KEYS[billing])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={shown(query.language)}
          onValueChange={(v) => controls.setFilter('language', pick(v))}
        >
          <SelectTrigger
            aria-label={t('deepResearchJobs.filters.language')}
            data-testid="deep-filter-language"
          >
            <SelectValue placeholder={t('deepResearchJobs.filters.language')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEEP_RESEARCH_ALL_VALUE}>
              {t('deepResearchJobs.filters.languageAll')}
            </SelectItem>
            {DEEP_RESEARCH_FILTER_LANGUAGES.map((code) => (
              <SelectItem key={code} value={code}>
                {code.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={shown(query.hasReport)}
          onValueChange={(v) => controls.setFilter('hasReport', pick(v))}
        >
          <SelectTrigger
            aria-label={t('deepResearchJobs.filters.report')}
            data-testid="deep-filter-report"
          >
            <SelectValue placeholder={t('deepResearchJobs.filters.report')} />
          </SelectTrigger>
          <SelectContent>
            {DEEP_RESEARCH_REPORT_FILTER_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={shown(option.value)}>
                {t(option.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">{t('deepResearchJobs.filters.from')}</span>
          <Input
            type="date"
            dir="ltr"
            value={query.from}
            data-testid="deep-filter-from"
            onChange={(event) => controls.setFilter('from', event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted-foreground">{t('deepResearchJobs.filters.to')}</span>
          <Input
            type="date"
            dir="ltr"
            value={query.to}
            data-testid="deep-filter-to"
            onChange={(event) => controls.setFilter('to', event.target.value)}
          />
        </label>
        <div className="flex items-end gap-2">
          <Select
            value={sortShown}
            onValueChange={(v) => controls.setSort(v as DeepResearchListSort)}
          >
            <SelectTrigger aria-label={t('deepResearchJobs.sort.label')} data-testid="deep-sort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEEP_RESEARCH_SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {t(option.labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t(
              query.order === 'desc'
                ? 'deepResearchJobs.sort.descending'
                : 'deepResearchJobs.sort.ascending',
            )}
            data-testid="deep-sort-order"
            onClick={controls.toggleOrder}
          >
            <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {controls.hasActiveFilters ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          data-testid="deep-filters-clear"
          onClick={controls.clearFilters}
        >
          <X className="me-1 h-4 w-4" aria-hidden="true" />
          {t('deepResearchJobs.filters.clear')}
        </Button>
      ) : null}
    </div>
  );
}
