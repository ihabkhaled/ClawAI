import { creditFromPayment } from '../../credit/utilities/credit-conversion.utility';
import type { NoticePriceVersion } from '../types/price-change-notice.types';

/**
 * The one place this module reads the frozen share fields of a price version (SPEC-plan-shares.md, still in
 * work): the monthly credit a version grants. A version without them falls back to the price on sale and the
 * plan's live rate, as plan-credit-terms.utility does.
 */
export function versionMonthlyCredit(
  version: NoticePriceVersion,
  monthlyOnSaleMinor: number,
  planCreditPercentBps: number,
): bigint {
  return creditFromPayment(
    version.monthlyBaseMinor ?? monthlyOnSaleMinor,
    version.creditPercentBps ?? planCreditPercentBps,
  );
}
