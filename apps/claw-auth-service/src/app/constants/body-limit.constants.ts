/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/** A job's money lookup and refund: up to 2,000 request ids of 128 characters (about 270 kB). */
export const CREDIT_JOB_BODY_ROUTE = /^\/api\/v1\/internal\/credit\/job-(?:debits|refund)\/?$/i;
export const CREDIT_JOB_BODY_LIMIT = '512kb';

/** The admin's plan model list: 5,000 rows (the DTO bound) of up to 1,350 bytes, every character escaped. */
export const PLAN_MODEL_ACCESS_BODY_ROUTE = /^\/api\/v1\/admin\/plans\/[^/]+\/model-access\/?$/i;
export const PLAN_MODEL_ACCESS_BODY_LIMIT = '8mb';

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
export const USER_AUTHORIZATION_PREFIX = 'Bearer ';
