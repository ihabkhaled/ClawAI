import type {
  FeatureAccessMap,
  FeatureAccessState,
  FeatureDenialReason,
  ProductFeature,
} from '@claw/shared-types';

import type { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import type { TranslateFunction } from '@/types/i18n.types';

/** The feature's platform switch as the user's own config endpoint reports it. */
export type FeaturePlatformState = {
  /** Null while it is not known. */
  isOpen: boolean | null;
  isLoading: boolean;
  /** The server could not check access: never read as denied. */
  isUnavailable: boolean;
};

export type FeatureAccessResolveInput = {
  feature: ProductFeature;
  isAdmin: boolean;
  permissions: readonly string[];
  planAccess: Partial<FeatureAccessMap> | undefined;
  isEntitlementsLoading: boolean;
  isEntitlementsError: boolean;
  platform: FeaturePlatformState;
};

export type FeatureAccessDecisionView = {
  status: FeatureAccessStatus;
  reason: FeatureDenialReason | null;
};

/** One feature as the interface sees it. */
export type FeatureAccessView = FeatureAccessDecisionView & {
  feature: ProductFeature;
  /** Navigation and entry points may be drawn (allowed, locked or unknown). */
  isListed: boolean;
  /** Buttons that start new work may be drawn (allowed or unknown). */
  canCreate: boolean;
  isLocked: boolean;
  isHidden: boolean;
  isLoading: boolean;
  isUnknown: boolean;
};

export type FeatureAccessByFeature = Partial<Record<ProductFeature, FeatureAccessView>>;

export type FeatureGateNoticeProps = {
  access: FeatureAccessView;
  /** True when the user already made content of this feature: it stays manageable. */
  hasContent: boolean;
  t: TranslateFunction;
};

export type PlanLockedOfferProps = {
  title: string;
  description: string;
  t: TranslateFunction;
};

export type FeatureUnavailableProps = {
  access: FeatureAccessView;
  t: TranslateFunction;
};

export type FeatureUpgradeDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feature: ProductFeature;
  t: TranslateFunction;
};

export type FeatureCreateActionProps = {
  access: FeatureAccessView;
  label: string;
  onCreate: () => void;
  onLockedClick: () => void;
  dataTour?: string;
  t: TranslateFunction;
};

export type FeatureAccessSelectProps = {
  id: string;
  label: string;
  value: FeatureAccessState;
  onChange: (value: FeatureAccessState) => void;
  disabled?: boolean;
  t: TranslateFunction;
};

/** One feature row of a plan card. */
export type PlanFeatureRow = {
  feature: ProductFeature;
  nameKey: string;
  valueKey: string;
  valueParams?: Record<string, string | number>;
  isIncluded: boolean;
};

export type PlanFeatureRowsInput = {
  featureAccess: Partial<FeatureAccessMap> | undefined;
  maxThreadGenerationsPerMonth: number | null | undefined;
  maxThreadGenerationsLifetime?: number | null;
  /** Features this viewer must not see at all (role denial or switched off platform). */
  omitted?: ReadonlySet<ProductFeature>;
};

export type PlanFeatureRowsProps = {
  rows: PlanFeatureRow[];
  t: TranslateFunction;
};

export type DeepResearchPlanLineInput = {
  /** Jobs a month from the catalogue: null = no cap, 0 = none, undefined = not served. */
  jobsPerMonth: number | null | undefined;
  /** Price of one job past the count, micro-USD, when the catalogue serves it. */
  overagePriceMicroUsd?: number | null;
  formatPrice: (microUsd: number) => string;
  /** Set only once Deep research is paid from credit: may this plan start a job. */
  payAsYouGo?: boolean;
  /** Days a report is kept: 0 = never deleted. */
  retentionDays?: number | null;
};

export type DeepResearchPlanLine = {
  key: string;
  params?: Record<string, string | number>;
};

export type PlanDeepResearchLineProps = {
  jobsPerMonth: number | null | undefined;
  overagePriceMicroUsd?: number | null;
  /** Set only once Deep research is paid from credit: may this plan start a job. */
  payAsYouGo?: boolean;
  /** Days a report is kept: 0 = never deleted. */
  retentionDays?: number | null;
};

export type PlanVideoLineProps = {
  /** The Free plan gets one drawn video a month; every paid plan films from its credit. */
  isFree: boolean;
  t: TranslateFunction;
};

export type VideoCreditNoticeProps = {
  t: TranslateFunction;
  className?: string;
};
