import type { DeepVendorDaySpend } from '../types/deep-dashboard.types';

/**
 * The seam to the platform's vendor spend of today. On main it is answered from the jobs' own ledger
 * (`vendorCostMicroUsd`); when the vendor read slice (`sp-platform-read`, `VendorSpendService` and its
 * `research.vendorDayCapMicroUsd` setting) lands, a provider of this token reads the live counter and the
 * cap instead. Nothing else in the dashboard changes.
 */
export abstract class VendorDaySpendPort {
  abstract today(now: Date): Promise<DeepVendorDaySpend>;
}
