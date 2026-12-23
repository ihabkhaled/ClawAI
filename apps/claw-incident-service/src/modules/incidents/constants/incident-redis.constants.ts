/** Redis key prefixes. Build a key as `<prefix><sha256 hex of the subject>`: no raw address or user id in a key. */
export const INCIDENT_BUDGET_KEY_PREFIX = 'incident:budget:';
export const INCIDENT_NONCE_KEY_PREFIX = 'incident:nonce:';
export const INCIDENT_CHALLENGE_KEY_PREFIX = 'incident:challenge:';
export const INCIDENT_CARDINALITY_KEY_PREFIX = 'incident:fingerprints:';

/** The fingerprint every event past the per-account cardinality cap is counted under. */
export const INCIDENT_OVERFLOW_FINGERPRINT = 'overflow';
