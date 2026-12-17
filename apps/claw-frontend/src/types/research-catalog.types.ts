import type { ResearchCatalogFilterValue } from '@/enums/research-catalog-filter-value.enum';
import type { ResearchCatalogFormError } from '@/enums/research-catalog-form-error.enum';
import type { ResearchCatalogNoticeKind } from '@/enums/research-catalog-notice-kind.enum';
import type { ResearchCatalogOwnershipLabel } from '@/enums/research-catalog-ownership-label.enum';
import type { ResearchCatalogSourceType } from '@/enums/research-catalog-source-type.enum';
import type { ResearchCatalogVerdict } from '@/enums/research-catalog-verdict.enum';

import type { PaginationMeta } from './pagination.types';

/** One row of `GET /research/catalog/sources` (research-service `CatalogSourceView`). */
export type ResearchCatalogSource = {
  id: string;
  domain: string;
  name: string;
  homeUrl: string;
  sourceType: ResearchCatalogSourceType;
  countries: string[];
  languages: string[];
  ownershipLabel: ResearchCatalogOwnershipLabel;
  ownershipSource: string | null;
  feedUrl: string | null;
  readRoute: string | null;
  lastVerdict: ResearchCatalogVerdict | null;
  lastProbedAt: string | null;
  successCount: number;
  failureCount: number;
  enabled: boolean;
  isSystem: boolean;
};

export type ResearchCatalogPage = { data: ResearchCatalogSource[]; meta: PaginationMeta };

export type ResearchCatalogFilters = {
  q: string;
  country: string;
  type: ResearchCatalogSourceType | ResearchCatalogFilterValue.ALL;
  /** A verdict, `UNPROBED`, or empty for all. */
  verdict:
    ResearchCatalogVerdict | ResearchCatalogFilterValue.UNPROBED | ResearchCatalogFilterValue.ALL;
  enabled:
    ResearchCatalogFilterValue.ON | ResearchCatalogFilterValue.OFF | ResearchCatalogFilterValue.ALL;
};

export type ResearchCatalogQuery = ResearchCatalogFilters & { page: number; limit: number };

export type CreateResearchCatalogSourceRequest = {
  domain: string;
  name?: string;
  sourceType: ResearchCatalogSourceType;
  countries: string[];
  languages: string[];
  ownershipLabel: ResearchCatalogOwnershipLabel;
  ownershipSource: string | null;
  feedUrl: string | null;
  enabled: boolean;
};

export type UpdateResearchCatalogSourceRequest = Partial<
  Omit<CreateResearchCatalogSourceRequest, 'domain'>
>;

/** `POST /research/catalog/sources/:id/probe`. */
export type ResearchCatalogProbeResult = {
  domain: string;
  verdict: ResearchCatalogVerdict;
  route: string | null;
  protocol: string | null;
  feedUrl: string | null;
  itemCount: number;
  latencyMs: number;
};

/** What the edit dialog holds: the text boxes as typed. */
export type ResearchCatalogFormValues = {
  domain: string;
  name: string;
  sourceType: ResearchCatalogSourceType;
  countries: string;
  languages: string;
  ownershipLabel: ResearchCatalogOwnershipLabel;
  ownershipSource: string;
  feedUrl: string;
  enabled: boolean;
};

/** One formatted admin text: `{name}` placeholders are replaced by `fillResearchCatalogText`. */
export type ResearchCatalogTextParams = Record<string, string | number>;

export type UseResearchCatalogFormReturn = {
  isOpen: boolean;
  editing: ResearchCatalogSource | null;
  values: ResearchCatalogFormValues;
  errorKey: ResearchCatalogFormError | null;
  isSaving: boolean;
  openCreate: () => void;
  openEdit: (source: ResearchCatalogSource) => void;
  close: () => void;
  setField: <K extends keyof ResearchCatalogFormValues>(
    key: K,
    value: ResearchCatalogFormValues[K],
  ) => void;
  submit: () => Promise<void>;
};

export type UseResearchCatalogReturn = {
  filters: ResearchCatalogFilters;
  setFilter: <K extends keyof ResearchCatalogFilters>(
    key: K,
    value: ResearchCatalogFilters[K],
  ) => void;
  page: number;
  pageSize: number;
  goToPage: (page: number) => void;
  setPageSize: (size: number) => void;
  rows: ResearchCatalogSource[];
  meta: PaginationMeta | null;
  isLoading: boolean;
  isError: boolean;
};

export type ResearchCatalogProbeNotice = { kind: ResearchCatalogNoticeKind; text: string } | null;

export type ResearchCatalogFiltersProps = {
  filters: ResearchCatalogFilters;
  onChange: UseResearchCatalogReturn['setFilter'];
};

export type ResearchCatalogTableProps = {
  rows: ResearchCatalogSource[];
  probingId: string | null;
  onProbe: (source: ResearchCatalogSource) => void;
  onEdit: (source: ResearchCatalogSource) => void;
  onToggle: (source: ResearchCatalogSource) => void;
};

export type ResearchCatalogFormDialogProps = { controller: UseResearchCatalogFormReturn };
