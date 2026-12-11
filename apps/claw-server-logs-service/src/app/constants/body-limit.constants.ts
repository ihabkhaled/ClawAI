/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * The log shipper's batch. Vector aims at 90,000 bytes (`infra/vector/vector.yaml`), but one entry is
 * never split: a line is read up to 256 KiB and continuation lines are joined to it, so a large dump
 * goes out as one oversized batch and every line in it was lost to a 413.
 */
export const CONTAINER_INGEST_BODY_ROUTE = /^\/api\/v1\/server-logs\/ingest\/containers\/?$/i;
export const CONTAINER_INGEST_BODY_LIMIT = '1mb';

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
