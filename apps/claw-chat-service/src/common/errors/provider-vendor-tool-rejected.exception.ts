import { BusinessException } from './business.exception';

/**
 * A provider refused the request because of a vendor tool we added (its own search, fetch or code tool): the
 * model, the account or the plan does not allow it. The answer is not lost: the chokepoint resends the turn once
 * without the tool. `message` is the same safe sentence any other provider failure carries.
 */
export class ProviderVendorToolRejectedException extends BusinessException {}
