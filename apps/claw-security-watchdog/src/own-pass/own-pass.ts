/**
 * Verifies a signed "it is us" pass (Ed25519, `node:crypto` only).
 *
 * Token text: base64url(payload JSON) + "." + base64url(signature over the first part).
 * The watchdog only ever holds public keys, so verifying is all this file does; signing lives
 * on the signer's machine (`scripts/watchdog/own-pass.mjs`).
 *
 * Order matters: the signature is checked before the payload is parsed, so an attacker cannot
 * learn anything from our parsing (or make us do unbounded JSON work) without a valid signature
 * over those exact bytes.
 */
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import {
  OWN_PASS_ACTORS,
  OWN_PASS_CLOCK_SKEW_MS,
  OWN_PASS_MAX_KEY_LIFETIME_MS,
  OWN_PASS_MAX_LIFETIME_MS,
  OWN_PASS_MAX_TOKEN_CHARS,
  OWN_PASS_MIN_NONCE_CHARS,
  OWN_PASS_NONCE_PATTERN,
  OWN_PASS_SCOPES,
  OWN_PASS_TOKEN_PARTS,
  OWN_PASS_TOKEN_SEPARATOR,
  OWN_PASS_VERSION,
} from './own-pass.constants';
import {
  type OwnPassPayload,
  type OwnPassPublicKey,
  OwnPassRejectionReason,
  type OwnPassScope,
  type OwnPassVerificationFailure,
  type OwnPassVerificationResult,
  type VerifyOwnPassInput,
} from './own-pass.types';

/** Reason-only failure, so every early return names exactly one cause. */
function reject(reason: OwnPassRejectionReason): OwnPassVerificationFailure {
  return { ok: false, reason };
}

/**
 * Decodes base64url into bytes, or `undefined` when the text is not canonical base64url.
 * `Buffer.from(..., 'base64url')` silently accepts junk, so the only trustworthy check is to
 * re-encode and compare: a token whose text is not what a real signer would have produced is
 * malformed, not merely badly signed.
 */
function decodeBase64Url(text: string): Buffer | undefined {
  if (text.length === 0) return undefined;
  if (!OWN_PASS_NONCE_PATTERN.test(text)) return undefined;
  const bytes = Buffer.from(text, 'base64url');
  if (bytes.length === 0) return undefined;
  return bytes.toString('base64url') === text ? bytes : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKnownActor(value: unknown): value is OwnPassPayload['actor'] {
  return OWN_PASS_ACTORS.some((actor) => actor === value);
}

function isKnownScope(value: unknown): value is OwnPassScope {
  return OWN_PASS_SCOPES.some((scope) => scope === value);
}

/**
 * Parses and shape-checks the payload. Anything this rejects is `malformed`: the signature was
 * already valid, but the signed text is not a pass this watchdog knows how to read.
 */
function parsePayload(bytes: Buffer): OwnPassPayload | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
  if (!isRecord(raw)) return undefined;

  const { v, actor, scopes, issuedAt, expiresAt, nonce } = raw;
  if (v !== OWN_PASS_VERSION) return undefined;
  if (!isKnownActor(actor)) return undefined;
  if (!Array.isArray(scopes) || scopes.length === 0) return undefined;
  if (!scopes.every(isKnownScope)) return undefined;
  // Duplicates make "which scopes does this cover" ambiguous, so they are malformed, not merged.
  if (new Set(scopes).size !== scopes.length) return undefined;
  if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) return undefined;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return undefined;
  if (typeof nonce !== 'string' || nonce.length < OWN_PASS_MIN_NONCE_CHARS) return undefined;
  if (!OWN_PASS_NONCE_PATTERN.test(nonce)) return undefined;

  const typedScopes: OwnPassScope[] = scopes.filter(isKnownScope);
  return { v, actor, scopes: typedScopes, issuedAt, expiresAt, nonce };
}

/** False for a key past its end date, dated too far ahead, or with a date that cannot be read. */
function isKeyInDate(key: OwnPassPublicKey, pass: OwnPassPayload): boolean {
  const until = Date.parse(key.validUntil);
  if (Number.isNaN(until)) return false;
  return pass.expiresAt <= until && until - pass.issuedAt <= OWN_PASS_MAX_KEY_LIFETIME_MS;
}

/**
 * Verifies one pass.
 *
 * Returns `{ ok: true, pass }` or `{ ok: false, reason }`; it never throws, whatever the caller
 * passes in. Checks run in a fixed order and the first failure wins: malformed -> bad-signature
 * -> too-long -> not-yet-valid -> expired -> key-retired -> replayed.
 */
export function verifyOwnPass(input: VerifyOwnPassInput): OwnPassVerificationResult {
  const token = typeof input.token === 'string' ? input.token : '';
  if (token.length === 0 || token.length > OWN_PASS_MAX_TOKEN_CHARS) {
    return reject(OwnPassRejectionReason.Malformed);
  }

  const parts = token.split(OWN_PASS_TOKEN_SEPARATOR);
  if (parts.length !== OWN_PASS_TOKEN_PARTS) return reject(OwnPassRejectionReason.Malformed);
  const [encodedPayload, encodedSignature] = parts;
  if (encodedPayload === undefined || encodedSignature === undefined) {
    return reject(OwnPassRejectionReason.Malformed);
  }

  const payloadBytes = decodeBase64Url(encodedPayload);
  const signatureBytes = decodeBase64Url(encodedSignature);
  if (!payloadBytes || !signatureBytes) return reject(OwnPassRejectionReason.Malformed);

  // The signed message is the encoded payload *text*, not the decoded JSON: it is the only form
  // both sides can reproduce byte-for-byte regardless of JSON whitespace or key order.
  const signedMessage = Buffer.from(encodedPayload, 'utf8');

  const isSignedWith = (publicKeyPem: string): boolean => {
    try {
      const keyObject = createPublicKey(publicKeyPem);
      return verifySignature(null, signedMessage, keyObject, signatureBytes);
    } catch {
      // A PEM we cannot read is simply a key that does not vouch for anything.
      return false;
    }
  };

  /** The listed keys of one actor that really signed these bytes. */
  const signingKeys = (actor: string): OwnPassPublicKey[] => {
    const listed = Object.entries(input.publicKeys).find(([name]) => name === actor)?.[1];
    return Array.isArray(listed)
      ? (listed as OwnPassPublicKey[]).filter((key) => isSignedWith(key.publicKey))
      : [];
  };

  const anyValidSignature = OWN_PASS_ACTORS.some((actor) => signingKeys(actor).length > 0);
  if (!anyValidSignature) return reject(OwnPassRejectionReason.BadSignature);

  const pass = parsePayload(payloadBytes);
  if (!pass) return reject(OwnPassRejectionReason.Malformed);

  // The pass must be signed by the key of the actor it names: a signature from some other actor's
  // key proves nothing about this actor, and would let one holder write passes for everyone.
  const actorKeys = signingKeys(pass.actor);
  if (actorKeys.length === 0) return reject(OwnPassRejectionReason.BadSignature);

  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : NaN;
  if (Number.isNaN(nowMs)) return reject(OwnPassRejectionReason.Malformed);

  if (pass.expiresAt - pass.issuedAt > OWN_PASS_MAX_LIFETIME_MS) {
    return reject(OwnPassRejectionReason.TooLong);
  }
  if (nowMs + OWN_PASS_CLOCK_SKEW_MS < pass.issuedAt) {
    return reject(OwnPassRejectionReason.NotYetValid);
  }
  if (nowMs - OWN_PASS_CLOCK_SKEW_MS >= pass.expiresAt) {
    return reject(OwnPassRejectionReason.Expired);
  }
  if (!actorKeys.some((key) => isKeyInDate(key, pass))) {
    return reject(OwnPassRejectionReason.KeyRetired);
  }
  if (input.isNonceUsed(pass.nonce)) return reject(OwnPassRejectionReason.Replayed);

  return { ok: true, pass };
}
