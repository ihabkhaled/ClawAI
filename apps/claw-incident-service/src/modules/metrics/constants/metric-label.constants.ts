/** Label values are our own enum words. Anything else is replaced, so request text can never become a series. */
export const METRIC_LABEL_VALUE_PATTERN = /^[A-Za-z_]{1,64}$/u;
export const METRIC_LABEL_FALLBACK = 'other';
