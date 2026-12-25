// invariant(security): most rows one plan model-access save may carry. It bounds the request body,
// the connector checks (25 calls at this size) and the rows written in one transaction. The catalogue
// is a few thousand models. Raise it together with PLAN_MODEL_ACCESS_BODY_LIMIT, in a release.
export const PLAN_MODEL_ACCESS_MAX_ROWS = 5_000;
