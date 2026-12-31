// invariant(wire): the internal routing route that lists every token-priced model.
export const MODEL_TOKEN_PRICES_PATH = '/api/v1/internal/router-models/costs/token-prices';
// invariant(unit): basis points in the whole, days in the month the credit is granted for, tokens in a million.
export const AFFORDABILITY_BPS_WHOLE = 10_000;
// invariant(unit): the month the plan credit is granted for.
export const AFFORDABILITY_DAYS_PER_MONTH = 30;
// invariant(unit): prices are quoted per million tokens.
export const AFFORDABILITY_TOKENS_PER_MILLION = 1_000_000;
// invariant(security): how long one price list is reused; a price change reaches plans within this.
export const MODEL_TOKEN_PRICES_CACHE_MS = 60_000;
// invariant(security): an entitlement read never waits longer than this on routing.
export const MODEL_TOKEN_PRICES_TIMEOUT_MS = 3_000;
