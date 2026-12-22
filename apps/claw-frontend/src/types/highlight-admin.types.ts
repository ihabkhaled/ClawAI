import type {
  HighlightAdminJobView,
  HighlightAdminOverview,
  HighlightAdminTiktokAppView,
  HighlightAdminYoutubeAppView,
  HighlightYoutubeAppRequirement,
  HighlightYoutubeAppState,
  HighlightPlanPolicy,
  HighlightPlatformModelRef,
  HighlightPolicyConfig,
  HighlightPolicySettings,
} from '@claw/shared-types';

import type { AdminHighlightsTab } from '@/enums/admin-highlights-tab.enum';
import type {
  HighlightPolicyChain,
  HighlightPolicyFieldKind,
  HighlightPolicySwitch,
} from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import type { UseAdminHighlightSourceFetchResult } from '@/types/highlight-source-fetch.types';
import type { PlatformModelCatalog } from '@/types/platform-model.types';

export type HighlightPolicyGlobalNumberKey = {
  [Key in keyof HighlightPolicyConfig]: HighlightPolicyConfig[Key] extends number ? Key : never;
}[keyof HighlightPolicyConfig];

export type HighlightPolicyPlanNumberKey = Exclude<keyof HighlightPlanPolicy, 'enabled'>;

export type HighlightPolicyField<TKey> = {
  key: TKey;
  labelKey: string;
  kind: HighlightPolicyFieldKind;
};

/** The policy being edited: the object itself, plus the numbers as the admin typed them. */
export type HighlightPolicyDraft = {
  config: HighlightPolicyConfig;
  /** Typed text by field path (`maxClipMs`, `plans.free.maxClips`, `defaultPlan.maxClips`). */
  texts: Record<string, string>;
};

export type HighlightPolicyDraftChange = (draft: HighlightPolicyDraft) => HighlightPolicyDraft;

export type HighlightPolicyBuild = { config: HighlightPolicyConfig; invalidPaths: string[] };

/** Why the server would refuse a value. `fieldLabelKey` names the other field of a two-field rule. */
export type HighlightPolicyProblem = {
  messageKey: string;
  params: Record<string, string>;
  fieldLabelKey?: string;
};

export type HighlightPolicyOrderRule = {
  field: HighlightPolicyGlobalNumberKey;
  other: HighlightPolicyGlobalNumberKey;
  /** True: `field` may not be below `other`. False: not above it. */
  mustBeAtLeast: boolean;
};

export type HighlightPolicyRow = {
  path: string;
  labelKey: string;
  value: string;
  isInvalid: boolean;
  isOptional: boolean;
  /** A default shown while nothing is stored (optional settings only). */
  placeholder?: string;
  problem: HighlightPolicyProblem | null;
};

export type HighlightPolicyPlanSection = {
  /** Null for `defaultPlan`. */
  slug: string | null;
  enabled: boolean;
  enabledProblem: HighlightPolicyProblem | null;
  rows: HighlightPolicyRow[];
};

export type UseAdminHighlightPolicyResult = {
  isLoading: boolean;
  isError: boolean;
  version: number | null;
  config: HighlightPolicySettings | null;
  /** The models the two platform chains may choose from. */
  modelCatalog: PlatformModelCatalog;
  globalRows: HighlightPolicyRow[];
  addedRows: HighlightPolicyRow[];
  /** Plan slugs that have their own limits row. */
  planSlugs: string[];
  /** Adds a plan's own limits row, copied from the default plan and enabled. */
  addPlan: (slug: string) => void;
  plans: HighlightPolicyPlanSection[];
  deniedPlatforms: string;
  note: string;
  isDirty: boolean;
  hasInvalid: boolean;
  isSaving: boolean;
  rollbackVersion: string;
  setText: (path: string, value: string) => void;
  setSwitch: (key: HighlightPolicySwitch, value: boolean) => void;
  setPlanEnabled: (slug: string | null, value: boolean) => void;
  setDeniedPlatforms: (value: string) => void;
  setChain: (chain: HighlightPolicyChain, refs: HighlightPlatformModelRef[]) => void;
  setNote: (value: string) => void;
  setRollbackVersion: (value: string) => void;
  save: () => void;
  rollback: () => void;
  retry: () => void;
};

export type UseAdminHighlightJobsResult = {
  jobs: HighlightAdminJobView[];
  isLoading: boolean;
  isError: boolean;
  /** True while a page is being read; the page on screen stays until the next one arrives. */
  isFetching: boolean;
  /** 1-based; only this page is rendered. */
  page: number;
  pageSize: number;
  hasPrevious: boolean;
  hasNext: boolean;
  goPrevious: () => void;
  goNext: () => void;
  setPageSize: (size: number) => void;
  retry: () => void;
  stopId: string | null;
  isStopping: boolean;
  askStop: (jobId: string) => void;
  dismissStop: () => void;
  confirmStop: () => void;
};

export type UseAdminHighlightTiktokResult = {
  view: HighlightAdminTiktokAppView | null;
  /** Null until the view is read. */
  state: HighlightYoutubeAppState | null;
  isConfigured: boolean;
  missing: HighlightYoutubeAppRequirement[];
  isLoading: boolean;
  isError: boolean;
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
  enabled: boolean;
  /** TikTok has audited the app: posts may be public. */
  audited: boolean;
  needsSecret: boolean;
  canSave: boolean;
  isSaving: boolean;
  setClientKey: (clientKey: string) => void;
  setClientSecret: (clientSecret: string) => void;
  setEnabled: (enabled: boolean) => void;
  setAudited: (audited: boolean) => void;
  save: () => void;
};

export type UseAdminHighlightYoutubeResult = {
  view: HighlightAdminYoutubeAppView | null;
  /** Null until the view is read. */
  state: HighlightYoutubeAppState | null;
  isConfigured: boolean;
  missing: HighlightYoutubeAppRequirement[];
  isLoading: boolean;
  isError: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  enabled: boolean;
  needsSecret: boolean;
  canSave: boolean;
  isSaving: boolean;
  setClientId: (value: string) => void;
  setClientSecret: (value: string) => void;
  setEnabled: (value: boolean) => void;
  save: () => void;
};

export type UseAdminHighlightsResult = {
  t: TranslateFunction;
  locale: string;
  overview: HighlightAdminOverview | null;
  isOverviewLoading: boolean;
  isOverviewError: boolean;
  retryOverview: () => void;
  tab: AdminHighlightsTab;
  setTab: (tab: AdminHighlightsTab) => void;
  jobs: UseAdminHighlightJobsResult;
  policy: UseAdminHighlightPolicyResult;
  youtube: UseAdminHighlightYoutubeResult;
  tiktok: UseAdminHighlightTiktokResult;
  sourceFetch: UseAdminHighlightSourceFetchResult;
};

export type AdminHighlightSectionProps = { controller: UseAdminHighlightsResult };

export type AdminHighlightJobsPagerProps = {
  jobs: UseAdminHighlightJobsResult;
  t: TranslateFunction;
};

export type AdminHighlightPolicySectionProps = {
  policy: UseAdminHighlightPolicyResult;
  t: TranslateFunction;
};

export type AdminHighlightPolicyProblemProps = {
  id: string;
  problem: HighlightPolicyProblem;
  t: TranslateFunction;
};

export type AdminHighlightPolicyRowsProps = {
  rows: HighlightPolicyRow[];
  onChange: (path: string, value: string) => void;
  t: TranslateFunction;
};

export type AdminHighlightChainProps = {
  chain: HighlightPolicyChain;
  titleKey: string;
  refs: HighlightPlatformModelRef[];
  catalog: PlatformModelCatalog;
  onChange: (chain: HighlightPolicyChain, refs: HighlightPlatformModelRef[]) => void;
  t: TranslateFunction;
};

export type AdminHighlightYoutubeStepsProps = { t: TranslateFunction };

export type AdminHighlightTiktokProps = {
  tiktok: UseAdminHighlightTiktokResult;
  t: TranslateFunction;
  locale: string;
};

export type AdminHighlightYoutubeProps = {
  youtube: UseAdminHighlightYoutubeResult;
  t: TranslateFunction;
};

export type HighlightPolicyEditors = {
  setText: UseAdminHighlightPolicyResult['setText'];
  setSwitch: UseAdminHighlightPolicyResult['setSwitch'];
  setPlanEnabled: UseAdminHighlightPolicyResult['setPlanEnabled'];
  setDeniedPlatforms: UseAdminHighlightPolicyResult['setDeniedPlatforms'];
  addPlan: UseAdminHighlightPolicyResult['addPlan'];
  setChain: UseAdminHighlightPolicyResult['setChain'];
};
