import { type AdminUserUsageStatistics } from '@claw/shared-types';

/** This UTC month's real provider cost beside the plan's money ceiling (REQ-QUOTA-001). Admin only. */
export type AdminUserProviderCost = {
  /** Settled platform cost in micro-USD, as a decimal string. Calls paid from own credit are not in it. */
  spentMicroUsd: string;
  /** `null` = no money ceiling applies; `'0'` = blocked. */
  ceilingMicroUsd: string | null;
  /** `null` when no plan limits this account: no plan, or an administrator. */
  planName: string | null;
};

export type AdminUserUsageStatisticsView = AdminUserUsageStatistics & {
  providerCost: AdminUserProviderCost;
};
