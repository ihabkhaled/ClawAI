// The display lists (plan catalog, credit packages) are cached for the admin setting
// `payment.planCatalogCacheTtlMs` (registry, rule 76), not a constant.

// A price version is IMMUTABLE once created, so it can be cached far longer —
// the row it describes can never change, only be retired.
// invariant(db-column): a plan price version row never changes, so its cache lifetime cannot change an amount
export const PLAN_PRICE_VERSION_CACHE_TTL_MS = 3_600_000;

export const PLAN_CATALOG_PATHS = {
  CATALOG: '/api/v1/internal/plans/catalog',
  PRICE: '/api/v1/internal/plans/price',
  PRICE_VERSION: '/api/v1/internal/plans/price-versions',
  BUYER_PRICES: '/api/v1/internal/plans/buyer-prices',
} as const;

// Auth owns the credit catalog beside `PlanPriceVersion`, so payment reaches it
// the same way it reaches a plan price: over the service-authenticated internal
// API, Zod-validated before the answer is allowed to become a charge.
export const CREDIT_PACKAGE_PATHS = {
  PACKAGES: '/api/v1/internal/credit/packages',
} as const;
