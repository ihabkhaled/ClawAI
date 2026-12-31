import type {
  DeepResearchPriceLineKey,
  DeepResearchQuote,
  DeepResearchQuoteLine,
} from '@claw/shared-types';

import type {
  DeepResearchExportFormat,
  DeepResearchJobBilling,
  DeepResearchJobOrigin,
  DeepResearchJobOwnership,
  DeepResearchJobReadRoute,
  DeepResearchJobSourceType,
  DeepResearchListSort,
} from '@/enums/deep-research-jobs.enum';
import type { AnswerExportOption } from '@/types/answer-export.types';
import type { ModelPickerGroup } from '@/types/component.types';
import type {
  DeepResearchBudgetChoice,
  DeepResearchBudgetTerms,
} from '@/types/deep-research-chat.types';
import type { DeepResearchJob, DeepResearchJobDetail } from '@/types/deep-research.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { SortOrder } from '@/types/observability-explorer.types';
import type { PaginationMeta } from '@/types/pagination.types';

/** One row of the jobs table: the job plus where it started and who paid. */
/** The fields the list adds to a job; the detail carries them too. */
export type DeepResearchJobListFields = {
  title: string;
  origin: DeepResearchJobOrigin;
  billing: DeepResearchJobBilling;
  stage: string | null;
  language: string | null;
  languages: string[];
  hasReport: boolean;
};

export type DeepResearchListedJob = DeepResearchJob & DeepResearchJobListFields;

/** A report waiting to be saved: its text and the format chosen. */
export type DeepResearchExportTarget = { content: string; option: AnswerExportOption };

/** `GET /research/deep/jobs?page&limit...` (the shared paginated shape). */
export type DeepResearchJobListResult = {
  data: DeepResearchListedJob[];
  meta: PaginationMeta;
};

export type DeepResearchListFilters = {
  status: string;
  origin: string;
  billing: string;
  language: string;
  from: string;
  to: string;
  hasReport: string;
};

/** What the table sends: the controls and the filters, all optional on the wire. */
export type DeepResearchListQuery = DeepResearchListFilters & {
  page: number;
  limit: number;
  /** A `DeepResearchListSort` value, or empty for the default order. */
  sort: string;
  order: SortOrder;
  q: string;
};

export type DeepResearchJobSourceView = {
  id: string;
  url: string;
  host: string;
  title: string | null;
  sourceType: DeepResearchJobSourceType;
  language: string | null;
  readRoute: DeepResearchJobReadRoute;
  ownershipLabel: DeepResearchJobOwnership | null;
  ownershipSource: string | null;
  read: boolean;
  failureCode: string | null;
  citationIndex: number | null;
};

/** `GET /research/deep/jobs/:id`, with the fields added for the detail page. */
export type DeepResearchJobFullDetail = DeepResearchJobDetail &
  DeepResearchJobListFields & {
    reportMarkdown?: string | null;
    reportWordCount?: number | null;
    sources?: DeepResearchJobSourceView[];
    consentActive?: boolean;
    pagesAttempted?: number;
    pagesBlocked?: number;
  };

/** Sources of one type, then of one language, in the order the server sent them. */
export type DeepResearchSourceGroup = {
  type: DeepResearchJobSourceType;
  languages: Array<{ language: string | null; sources: DeepResearchJobSourceView[] }>;
};

export type DeepResearchListControls = {
  searchDraft: string;
  query: DeepResearchListQuery;
  hasActiveFilters: boolean;
  setSearchDraft: (value: string) => void;
  setFilter: (name: keyof DeepResearchListFilters, value: string) => void;
  clearFilters: () => void;
  setSort: (column: DeepResearchListSort) => void;
  toggleOrder: () => void;
  setLimit: (limit: number) => void;
  setPage: (page: number) => void;
};

export type UseDeepResearchJobsListReturn = {
  controls: DeepResearchListControls;
  result: DeepResearchJobListResult | null;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  refetch: () => void;
};

export type DeepResearchRowExport = {
  exportingId: string | null;
  failedId: string | null;
  exportJob: (jobId: string, format: DeepResearchExportFormat) => void;
};

export type UseDeepResearchRowActionsReturn = {
  errorKey: string | null;
  deletingId: string | null;
  pendingDelete: DeepResearchListedJob | null;
  askDelete: (job: DeepResearchListedJob) => void;
  dismissDelete: () => void;
  confirmDelete: () => void;
  pendingCancel: DeepResearchListedJob | null;
  askCancel: (job: DeepResearchListedJob) => void;
  dismissCancel: () => void;
  export: DeepResearchRowExport;
};

export type DeepResearchJobsToolbarProps = {
  t: TranslateFunction;
  controls: DeepResearchListControls;
};

export type DeepResearchJobsTableProps = {
  t: TranslateFunction;
  locale: string;
  list: UseDeepResearchJobsListReturn;
  actions: UseDeepResearchRowActionsReturn;
};

export type DeepResearchJobRowActionsProps = {
  t: TranslateFunction;
  job: DeepResearchListedJob;
  actions: UseDeepResearchRowActionsReturn;
};

/** The extras the server quoted, what is ticked, and the budget range that follows from it. */
export type DeepResearchOptionsChoice = {
  rows: (DeepResearchQuoteLine & { checked: boolean; disabled: boolean })[];
  chosen: DeepResearchQuoteLine[];
  minMicroUsd: number;
  maxMicroUsd: number;
  toggle: (key: DeepResearchPriceLineKey) => void;
};

export type UseDeepResearchOptionsReturn = {
  /** Set when the server quotes this person: they pay under it. */
  quote: DeepResearchQuote | null;
  choice: DeepResearchOptionsChoice | null;
  reset: () => void;
};

export type DeepResearchOptionListProps = {
  t: TranslateFunction;
  locale: string;
  options: DeepResearchOptionsChoice;
};

export type DeepResearchRetentionLineProps = {
  t: TranslateFunction;
  /** Days a report is kept: 0 = never deleted; null or absent: the server did not say. */
  days: number | null | undefined;
};

export type DeepResearchConsentDialogProps = {
  /** Set when the server quoted this job: the box no longer speaks of included jobs. */
  quote?: DeepResearchQuote | null;
  /** Extras offered for this job; absent or null shows none. */
  options?: DeepResearchOptionsChoice | null;
  t: TranslateFunction;
  locale: string;
  open: boolean;
  /** Set when the job is bought with a budget: the picker replaces the flat price. */
  budget: DeepResearchBudgetChoice | null;
  /** True when included jobs are left and the person is buying an extra job with its own budget. */
  extraJob?: boolean;
  /** The price as shown, for example "$1.00". */
  price: string;
  isStarting: boolean;
  onConfirm: (budgetMicroUsd?: number) => void;
  onClose: () => void;
};

export type DeepResearchBudgetPickerProps = {
  t: TranslateFunction;
  locale: string;
  choice: DeepResearchBudgetChoice;
  value: number;
  onChange: (microUsd: number) => void;
};

export type DeepResearchModelChoice = { provider: string; model: string } | null;

export type DeepResearchJobDetailProps = {
  t: TranslateFunction;
  locale: string;
  job: DeepResearchJobFullDetail;
  isAttaching: boolean;
  isCancelOpen: boolean;
  onUseInChat: (job: DeepResearchJobFullDetail) => void;
  onAskCancel: () => void;
  onDismissCancel: () => void;
};

export type DeepResearchCancelDialogProps = {
  t: TranslateFunction;
  jobId: string;
  money: DeepResearchJob['money'];
  onClose: () => void;
};

export type DeepResearchReportExpiryProps = {
  t: TranslateFunction;
  locale: string;
  reportExpiresAt: string | undefined;
  reportNeverExpires: boolean | undefined;
};

export type DeepResearchSourceGroupsProps = {
  t: TranslateFunction;
  sources: DeepResearchJobSourceView[];
};

export type UseDeepResearchJobDetailReturn = {
  job: DeepResearchJobFullDetail | null;
  isLoading: boolean;
  isNotFound: boolean;
  isError: boolean;
  isAttaching: boolean;
  isCancelOpen: boolean;
  actionErrorKey: string | null;
  useInChat: (job: DeepResearchJobFullDetail) => void;
  askCancel: () => void;
  dismissCancel: () => void;
};

/** What a person has left this month, as `GET eligibility` sends it (`allowance`). */
export type DeepResearchJobsAllowance = {
  /** Null: no monthly cap. */
  limit: number | null;
  used: number;
  /** Null: no cap. */
  remaining: number | null;
  priceMicroUsd: number;
  creditAvailableMicroUsd: number;
  /** Administrators are neither counted nor charged. */
  exempt: boolean;
  /** The budget picker's terms; null from an older server, which keeps the flat price. */
  budget: DeepResearchBudgetTerms | null;
};

export type UseDeepResearchModelChoiceReturn = {
  groups: ModelPickerGroup[];
  isLoading: boolean;
  value: string;
  autoValue: string;
  onChange: (value: string | null) => void;
};

export type DeepResearchModelFieldProps = {
  t: TranslateFunction;
  model: DeepResearchModelChoice;
  onPick: (model: DeepResearchModelChoice) => void;
};

export type DeepResearchAllowanceLineProps = {
  t: TranslateFunction;
  allowance: DeepResearchJobsAllowance;
  locale: string;
};

export type DeepResearchStatusBadgeProps = {
  t: TranslateFunction;
  status: DeepResearchJob['status'];
  cancelRequested: boolean;
  testId?: string;
};

/** The "Buy Deep research" card's state (billing pages). */
export type DeepResearchBuyState = {
  /** False hides the card: no budget terms, an administrator, or Deep research not available. */
  offered: boolean;
  /** Null when the credit does not reach the smallest budget. */
  choice: DeepResearchBudgetChoice | null;
  value: number;
  onChange: (microUsd: number) => void;
  hasNoCredit: boolean;
};
