/**
 * The only `details` keys of an `audit.event` that are stored: ids, codes, counts and an admin's own
 * provider name. Never an address, a file name, a topic or a key. A sender that adds a fact worth
 * keeping adds its key here; until then the fact is dropped, not refused.
 */
export const AUDIT_EVENT_DETAIL_KEYS: readonly string[] = [
  // workspace-service, `file_delivery`
  'channel',
  'sizeBytes',
  'origin',
  'outcome',
  // research-service, `deep_research_job`
  'event',
  'billing',
  'size',
  'priceMicroUsd',
  'status',
  'stopReason',
  'pagesRead',
  'sources',
  // research-service, `search_provider.*`
  'providerName',
  'vendor',
  'templateSlug',
  'rows',
];

// invariant(security): no field of this event is long; anything longer is not one of ours and is cut.
export const AUDIT_EVENT_TEXT_MAX = 256;

/** How a Mongo id is written in hex: 12 bytes. */
export const AUDIT_ROW_ID_LENGTH = 24;

/** What MongoDB answers when the id is already there. */
export const MONGO_DUPLICATE_KEY = 11_000;
