// invariant(math): one US cent is 10,000 micro-USD.
export const MICRO_USD_PER_MINOR_UNIT = 10_000;
// invariant(math): months in a year.
export const MONTHS_PER_YEAR = 12;
// invariant(math): one percent is 100 basis points.
export const BASIS_POINTS_PER_PERCENT = 100;
// A percentage has at most two decimals, the finest step a basis point can hold.
export const PERCENT_WHOLE_PATTERN = /^\d{1,3}$/u;
export const PERCENT_FRACTION_PATTERN = /^\d{1,2}$/u;
// A micro-USD amount on the wire: a non-negative whole number as text.
export const MICRO_USD_TEXT_PATTERN = /^\d{1,15}$/u;
export const PLAN_SHARE_INVALID_KEY = 'adminPlans.form.shareInvalid';
export const PLAN_SHARE_SUM_INVALID_KEY = 'adminPlans.form.shareSumInvalid';
