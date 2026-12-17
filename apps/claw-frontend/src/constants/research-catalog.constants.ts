import { ResearchCatalogFilterValue } from '@/enums/research-catalog-filter-value.enum';
import { ResearchCatalogOwnershipLabel } from '@/enums/research-catalog-ownership-label.enum';
import { ResearchCatalogSourceType } from '@/enums/research-catalog-source-type.enum';
import { ResearchCatalogVerdict } from '@/enums/research-catalog-verdict.enum';
import type {
  ResearchCatalogFilters,
  ResearchCatalogFormValues,
} from '@/types/research-catalog.types';

/** research-service admin route (guarded by RESEARCH_PROVIDERS_MANAGE). */
export const RESEARCH_CATALOG_BASE = '/research/catalog/sources';

export const RESEARCH_CATALOG_QUERY_KEY = 'researchCatalog';

/** The "no filter" value of a select (a Select item cannot be an empty string). */
export const RESEARCH_CATALOG_ALL = '__all__';

export const RESEARCH_CATALOG_EMPTY_FILTERS: ResearchCatalogFilters = {
  q: '',
  country: '',
  type: ResearchCatalogFilterValue.ALL,
  verdict: ResearchCatalogFilterValue.ALL,
  enabled: ResearchCatalogFilterValue.ALL,
};

export const RESEARCH_CATALOG_TYPES: readonly ResearchCatalogSourceType[] =
  Object.values(ResearchCatalogSourceType);

export const RESEARCH_CATALOG_VERDICTS: readonly ResearchCatalogVerdict[] =
  Object.values(ResearchCatalogVerdict);

export const RESEARCH_CATALOG_LABELS: readonly ResearchCatalogOwnershipLabel[] = Object.values(
  ResearchCatalogOwnershipLabel,
);

export const RESEARCH_CATALOG_EMPTY_FORM: ResearchCatalogFormValues = {
  domain: '',
  name: '',
  sourceType: ResearchCatalogSourceType.NEWS,
  countries: '',
  languages: '',
  ownershipLabel: ResearchCatalogOwnershipLabel.UNKNOWN,
  ownershipSource: '',
  feedUrl: '',
  enabled: true,
};

/** Page sizes the server accepts (`CATALOG_PAGE_SIZES`); all are in the shared Pagination options. */
export const RESEARCH_CATALOG_PAGE_SIZE = 25;
