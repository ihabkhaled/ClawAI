/**
 * The price rules this image can run. A job whose `pricePolicyVersion` is empty follows the old rule and is always
 * taken; a job of a rule that is not listed here was started by a newer image and is left for it: never claimed,
 * settled, handed over or ended, and never in the way of the jobs behind it.
 */
// invariant(protocol): a rule is listed only in the release whose code can price it; auth-service has the same list
export const DEEP_IMPLEMENTED_PRICE_POLICIES: readonly number[] = [1];

// invariant(protocol): the rule of an empty version and the only one every released image understands
export const DEEP_BASE_PRICE_POLICY = 1;

/** Answered as a 503, not a refusal, so the sender keeps the message and tries again when a newer image is back. */
export const DEEP_PRICE_POLICY_UNKNOWN_CODE = 'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN';

/** Stands in for the text of a deleted report whose price is still owed: that a report existed decides the price. */
export const DEEP_DELETED_REPORT_MARK = '[deleted]';
