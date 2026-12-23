/** Request headers of a signed batch (lower case, as Node reads them). */
export const INCIDENT_KEY_ID_HEADER = 'x-claw-incident-key-id';
export const INCIDENT_TIMESTAMP_HEADER = 'x-claw-incident-timestamp';
export const INCIDENT_NONCE_HEADER = 'x-claw-incident-nonce';
export const INCIDENT_SIGNATURE_HEADER = 'x-claw-incident-signature';

/** First line of each signed text, so a signature made for one purpose never passes for another. */
export const INCIDENT_BATCH_SIGNATURE_DOMAIN = 'clawai-incident-batch-v1';
export const INCIDENT_REGISTER_SIGNATURE_DOMAIN = 'clawai-incident-register-v1';
export const INCIDENT_ROTATE_SIGNATURE_DOMAIN = 'clawai-incident-rotate-v1';

// invariant(wire): an Ed25519 public key is 32 bytes and a signature 64 bytes (RFC 8032)
export const ED25519_PUBLIC_KEY_BYTES = 32;
// invariant(wire): an Ed25519 signature is 64 bytes (RFC 8032)
export const ED25519_SIGNATURE_BYTES = 64;

/** 32 bytes as base64url without padding. */
export const ED25519_PUBLIC_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
/** 64 bytes as base64url without padding. */
export const ED25519_SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{86}$/u;
/** Unix SECONDS, exactly ten digits: milliseconds, signs and other text never match. */
export const INCIDENT_TIMESTAMP_PATTERN = /^\d{10}$/u;
/** 16 to 48 random bytes as base64url. */
export const INCIDENT_NONCE_PATTERN = /^[A-Za-z0-9_-]{22,64}$/u;
export const INCIDENT_KEY_ID_PATTERN = /^[a-z0-9]{20,64}$/u;

// invariant(security): a registration challenge is 32 random bytes so it can never be guessed
export const INCIDENT_CHALLENGE_BYTES = 32;
export const INCIDENT_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
