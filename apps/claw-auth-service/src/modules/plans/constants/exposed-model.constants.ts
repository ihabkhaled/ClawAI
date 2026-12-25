// Plan model access is validated against connector-service before it is
// persisted. MAX_PAIRS is the connector endpoint's own array limit, per call:
// a longer list is asked about in several calls.
export const EXPOSED_MODEL_VALIDATION_PATH = '/api/v1/internal/connectors/models/validate-exposed';
export const EXPOSED_MODEL_VALIDATION_TIMEOUT_MS = 5_000;
export const EXPOSED_MODEL_VALIDATION_MAX_PAIRS = 200;
