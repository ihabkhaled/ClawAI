import type { ModelBillingFilter } from '@/enums/model-billing.enum';
import type { ModelCostPerUnitField } from '@/enums/model-cost-per-unit-field.enum';
import type { ModelCostTab } from '@/enums/model-cost-tab.enum';
import type { ModelPriceBasis } from '@/enums/model-price-basis.enum';
import type {
  ModelPricingSource,
  ModelPricingSourceFilter,
} from '@/enums/model-pricing-source.enum';
import type { CostClass } from '@/enums/router-models.enum';

import type { TranslateFunction } from './i18n.types';
import type {
  ModelBillingCounts,
  ModelBillingInfo,
  ProviderCreditPolicy,
} from './model-billing.types';

// ─── Backend DTO mirrors (claw-routing-service router-models/costs) ──────────

/**
 * One row of `GET /router-models/costs/catalog`.
 *
 * Every rate is an INTEGER of micro-USD per million tokens — 2_500_000 means
 * $2.50 / 1M tokens. It stays an integer through the repository, the hook and
 * the table; only the cell renderer turns it into a string. Money never
 * becomes a float on this path.
 */
export type ModelCostCatalogRow = {
  provider: string;
  modelKey: string;
  displayName: string | null;
  pricingSource: ModelPricingSource;
  // How far to trust the stored price; null when the model has no price at all.
  // Optional so an older routing-service that does not send it still renders.
  priceBasis?: ModelPriceBasis | null;
  inputPerMillionMicroUsd: number | null;
  outputPerMillionMicroUsd: number | null;
  cachedInputPerMillionMicroUsd: number | null;
  // Audio input tokens, priced apart by some models (Gemini Flash-Lite). Null means audio
  // is billed at the input rate, not that it is free. Optional so an older routing-service
  // that does not send it still renders.
  audioInputPerMillionMicroUsd?: number | null;
  // Cached audio tokens, where listed apart. Null means they are billed like any cached input.
  cachedAudioInputPerMillionMicroUsd?: number | null;
  // Long-prompt tier: over the threshold the whole request bills at these rates. Null = none.
  // Optional so an older routing-service that does not send them still renders.
  longContextThresholdTokens?: number | null;
  longContextInputPerMillionMicroUsd?: number | null;
  longContextCachedInputPerMillionMicroUsd?: number | null;
  longContextOutputPerMillionMicroUsd?: number | null;
  // Per-unit prices in integer micro-USD for one picture, second, character, search or tool call.
  // Optional so a routing-service that does not send them still renders; undefined is "not known"
  // and null is "no price of this kind".
  imagePerUnitMicroUsd?: number | null;
  videoPerUnitMicroUsd?: number | null;
  audioPerUnitMicroUsd?: number | null;
  ttsPerCharacterMicroUsd?: number | null;
  searchCallPerUnitMicroUsd?: number | null;
  toolCallPerUnitMicroUsd?: number | null;
  costClass: string;
  isAdminOverride: boolean;
  version: number;
  lastVerifiedAt: string | null;
};

/** One row of `GET /router-models/costs/unpriced`. */
export type UnpricedModelRow = {
  provider: string;
  modelKey: string;
  displayName: string | null;
  pricingSource: ModelPricingSource;
  // False when the connector exposes the model but routing has no registry row.
  inRegistry: boolean;
};

export type UnpricedModelPage = {
  items: UnpricedModelRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type UnpricedModelQuery = {
  page: number;
  pageSize: number;
  search: string;
};

/**
 * Body of `POST /router-models/costs`. Publishing mints a NEW immutable
 * version and pins the model as an admin override, which automated sync will
 * then refuse to overwrite.
 */
export type PublishModelCostRequest = {
  provider: string;
  modelKey: string;
  inputPerMillionMicroUsd: number | null;
  outputPerMillionMicroUsd: number | null;
  cachedInputPerMillionMicroUsd: number | null;
  // Always sent: the form's value is the operator's answer. Null clears the rate (audio is then
  // billed at the input rate); a publish that left the field out would keep the old rate.
  audioInputPerMillionMicroUsd: number | null;
  cachedAudioInputPerMillionMicroUsd: number | null;
  // Always sent, like the audio rates: all null removes the tier.
  longContextThresholdTokens: number | null;
  longContextInputPerMillionMicroUsd: number | null;
  longContextCachedInputPerMillionMicroUsd: number | null;
  longContextOutputPerMillionMicroUsd: number | null;
  // Per-unit prices. A field left out keeps the replaced version's price; a number sets it and
  // null clears it. Only sent as null when the catalogue row showed the field was known.
  imagePerUnitMicroUsd?: number | null;
  videoPerUnitMicroUsd?: number | null;
  audioPerUnitMicroUsd?: number | null;
  ttsPerCharacterMicroUsd?: number | null;
  searchCallPerUnitMicroUsd?: number | null;
  toolCallPerUnitMicroUsd?: number | null;
  /** Left out for a first price the operator did not class: the server derives it. */
  costClass?: CostClass;
};

export type PublishModelCostResponse = {
  version: number;
};

// ─── Form ───────────────────────────────────────────────────────────────────

/**
 * The edit dialog's fields as the operator types them: dollars per million
 * tokens, as raw strings. Strings rather than numbers so a half-typed "2." is
 * representable and so the conversion to integer micro-USD happens exactly
 * once, on submit, in `dollarsPerMillionToMicroUsd`.
 */
export type ModelCostFormState = {
  inputDollarsPerMillion: string;
  outputDollarsPerMillion: string;
  cachedInputDollarsPerMillion: string;
  audioInputDollarsPerMillion: string;
  cachedAudioInputDollarsPerMillion: string;
  longContext: ModelCostLongContextState;
  perUnit: ModelCostPerUnitState;
  /** null = not picked, for a model that has no price yet. */
  costClass: CostClass | null;
};

/** The per-unit prices as typed: dollars for one unit, as raw strings. */
export type ModelCostPerUnitState = Record<ModelCostPerUnitField, string>;

export type ModelCostPerUnitErrors = Record<ModelCostPerUnitField, string | null>;

/** The long-prompt tier as typed: a token threshold and dollars per million. */
export type ModelCostLongContextState = {
  thresholdTokens: string;
  inputDollarsPerMillion: string;
  cachedInputDollarsPerMillion: string;
  outputDollarsPerMillion: string;
};

export type ModelCostLongContextErrors = Record<keyof ModelCostLongContextState, string | null>;

export type ModelCostFormErrors = {
  inputDollarsPerMillion: string | null;
  outputDollarsPerMillion: string | null;
  cachedInputDollarsPerMillion: string | null;
  audioInputDollarsPerMillion: string | null;
  cachedAudioInputDollarsPerMillion: string | null;
  longContext: ModelCostLongContextErrors;
  perUnit: ModelCostPerUnitErrors;
};

export type UseModelCostFormResult = {
  state: ModelCostFormState;
  errors: ModelCostFormErrors;
  isValid: boolean;
  setInputDollarsPerMillion: (value: string) => void;
  setOutputDollarsPerMillion: (value: string) => void;
  setCachedInputDollarsPerMillion: (value: string) => void;
  setAudioInputDollarsPerMillion: (value: string) => void;
  setCachedAudioInputDollarsPerMillion: (value: string) => void;
  setCostClass: (value: CostClass) => void;
  setLongContext: (field: keyof ModelCostLongContextState, value: string) => void;
  setPerUnit: (field: ModelCostPerUnitField, value: string) => void;
  buildRequest: () => PublishModelCostRequest | null;
};

// ─── Hook results ───────────────────────────────────────────────────────────

export type UseModelCostCatalogResult = {
  rows: ModelCostCatalogRow[];
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  refetch: () => void;
};

export type UseUnpricedModelCostsResult = {
  rows: UnpricedModelRow[];
  total: number;
  page: number;
  totalPages: number;
  search: string;
  onSearchChange: (value: string) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  onRetry: () => void;
};

export type UseModelCostFiltersResult = {
  sourceFilter: ModelPricingSource | ModelPricingSourceFilter;
  setSourceFilter: (value: ModelPricingSource | ModelPricingSourceFilter) => void;
  search: string;
  setSearch: (value: string) => void;
};

export type UsePublishModelCostResult = {
  publish: (request: PublishModelCostRequest) => void;
  isPending: boolean;
  error: Error | null;
  reset: () => void;
};

export type UseModelCostEditDialogResult = {
  isOpen: boolean;
  editing: ModelCostCatalogRow | null;
  open: (row: ModelCostCatalogRow) => void;
  close: () => void;
  setOpen: (open: boolean) => void;
};

export type UseModelCostBillingResult = {
  policy: ProviderCreditPolicy;
  isPolicyError: boolean;
  billingFilter: ModelBillingFilter;
  setBillingFilter: (value: ModelBillingFilter) => void;
  counts: ModelBillingCounts;
  resolveBilling: (row: ModelCostCatalogRow) => ModelBillingInfo;
};

/** Per-source row counts, so the banner can name the work without recounting. */
export type ModelCostSourceCounts = Record<ModelPricingSource, number>;

export type UseModelCostsPageResult = {
  t: TranslateFunction;
  // The rows on screen now ("Show more" pages through the filtered list).
  rows: ModelCostCatalogRow[];
  filteredCount: number;
  hasMore: boolean;
  onShowMore: () => void;
  totalCount: number;
  billingFilter: ModelBillingFilter;
  onBillingFilterChange: (value: ModelBillingFilter) => void;
  billingCounts: ModelBillingCounts;
  resolveBilling: (row: ModelCostCatalogRow) => ModelBillingInfo;
  isPolicyError: boolean;
  activeFilterCount: number;
  counts: ModelCostSourceCounts;
  needsAttentionCount: number;
  tab: ModelCostTab;
  onTabChange: (tab: ModelCostTab) => void;
  unpriced: UseUnpricedModelCostsResult;
  onPriceUnpriced: (row: UnpricedModelRow) => void;
  sourceFilter: ModelPricingSource | ModelPricingSourceFilter;
  onSourceFilterChange: (value: ModelPricingSource | ModelPricingSourceFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  onRetry: () => void;
  editing: ModelCostCatalogRow | null;
  isDialogOpen: boolean;
  onEdit: (row: ModelCostCatalogRow) => void;
  onDialogOpenChange: (open: boolean) => void;
  onSubmit: (request: PublishModelCostRequest) => void;
  isPublishing: boolean;
  publishError: Error | null;
};

// ─── Component prop types ───────────────────────────────────────────────────

export type ModelCostFilterBarProps = {
  sourceFilter: ModelPricingSource | ModelPricingSourceFilter;
  counts: ModelCostSourceCounts;
  totalCount: number;
  search: string;
  onSourceFilterChange: (value: ModelPricingSource | ModelPricingSourceFilter) => void;
  onSearchChange: (value: string) => void;
  billingFilter: ModelBillingFilter;
  billingCounts: ModelBillingCounts;
  onBillingFilterChange: (value: ModelBillingFilter) => void;
  activeFilterCount: number;
  t: TranslateFunction;
};

/** The chip groups, shown inline on a mouse and inside a sheet on touch. */
export type ModelCostFilterChipsProps = {
  sourceFilter: ModelPricingSource | ModelPricingSourceFilter;
  counts: ModelCostSourceCounts;
  totalCount: number;
  onSourceFilterChange: (value: ModelPricingSource | ModelPricingSourceFilter) => void;
  billingFilter: ModelBillingFilter;
  billingCounts: ModelBillingCounts;
  onBillingFilterChange: (value: ModelBillingFilter) => void;
  t: TranslateFunction;
};

export type ModelCostFilterSheetProps = ModelCostFilterChipsProps & {
  activeFilterCount: number;
};

export type ModelCostAttentionBannerProps = {
  fallbackCount: number;
  unpricedCount: number;
  t: TranslateFunction;
};

export type ModelCostTableProps = {
  rows: ModelCostCatalogRow[];
  onEdit: (row: ModelCostCatalogRow) => void;
  resolveBilling: (row: ModelCostCatalogRow) => ModelBillingInfo;
  t: TranslateFunction;
};

export type ModelCostPriceBasisBadgeProps = {
  basis: ModelPriceBasis | null | undefined;
  t: TranslateFunction;
};

export type ModelCostUnpricedPanelProps = {
  unpriced: UseUnpricedModelCostsResult;
  onPrice: (row: UnpricedModelRow) => void;
  resolveBilling: (row: ModelCostCatalogRow) => ModelBillingInfo;
  t: TranslateFunction;
};

export type ModelCostSourceBadgeProps = {
  source: ModelPricingSource;
  t: TranslateFunction;
};

export type ModelCostEditFormProps = {
  row: ModelCostCatalogRow;
  isSubmitting: boolean;
  submitError: Error | null;
  onCancel: () => void;
  onSubmit: (request: PublishModelCostRequest) => void;
  t: TranslateFunction;
};

export type ModelCostLongContextFieldsProps = {
  state: ModelCostLongContextState;
  errors: ModelCostLongContextErrors;
  onChange: (field: keyof ModelCostLongContextState, value: string) => void;
  t: TranslateFunction;
};

export type ModelCostPerUnitFieldsProps = {
  state: ModelCostPerUnitState;
  errors: ModelCostPerUnitErrors;
  onChange: (field: ModelCostPerUnitField, value: string) => void;
  t: TranslateFunction;
};

export type ModelCostStandInNoticeProps = {
  row: ModelCostCatalogRow;
  t: TranslateFunction;
};

export type ModelCostEditDialogProps = {
  open: boolean;
  row: ModelCostCatalogRow | null;
  isSubmitting: boolean;
  submitError: Error | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (request: PublishModelCostRequest) => void;
  t: TranslateFunction;
};
