import { createHash, createPublicKey, verify } from 'node:crypto';

import {
  ED25519_PUBLIC_KEY_BYTES,
  ED25519_PUBLIC_KEY_PATTERN,
  ED25519_SIGNATURE_BYTES,
  ED25519_SIGNATURE_PATTERN,
  INCIDENT_BATCH_SIGNATURE_DOMAIN,
  INCIDENT_REGISTER_SIGNATURE_DOMAIN,
  INCIDENT_ROTATE_SIGNATURE_DOMAIN,
} from '../constants/incident-signature.constants';
import type {
  IncidentBatchSignatureInput,
  IncidentRegisterSignatureInput,
  IncidentRotateSignatureInput,
} from '../types/incident-signature.types';

/** Lower-case hex SHA-256: the body hash of a batch, and the content hash of an event. */
export function sha256Hex(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * The exact text a client signs for a batch: UTF-8, eight lines joined by one LF, no LF at the end.
 *
 *   clawai-incident-batch-v1
 *   POST
 *   /api/v1/incidents/events
 *   <sha256 hex of the body bytes>
 *   <unix seconds>
 *   <nonce>
 *   <installation id>
 *   <key id>
 */
export function buildBatchSigningText(input: IncidentBatchSignatureInput): string {
  return [
    INCIDENT_BATCH_SIGNATURE_DOMAIN,
    input.method,
    input.path,
    input.bodySha256,
    input.timestamp,
    input.nonce,
    input.installationId,
    input.keyId,
  ].join('\n');
}

/** Signed by the NEW key when it is registered: proof that the caller holds the private half. */
export function buildRegisterSigningText(input: IncidentRegisterSignatureInput): string {
  return [
    INCIDENT_REGISTER_SIGNATURE_DOMAIN,
    input.challenge,
    input.installationId,
    input.publicKey,
  ].join('\n');
}

/** Signed by the OLD key and by the NEW key when a key is rotated. */
export function buildRotateSigningText(input: IncidentRotateSignatureInput): string {
  return [INCIDENT_ROTATE_SIGNATURE_DOMAIN, input.challenge, input.keyId, input.newPublicKey].join(
    '\n',
  );
}

/**
 * Decodes base64url and refuses a second spelling of the same bytes (loose trailing bits), so one key can never be
 * stored twice under two texts.
 */
function decodeExact(value: string, pattern: RegExp, bytes: number): Buffer | null {
  if (!pattern.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === bytes && decoded.toString('base64url') === value ? decoded : null;
}

export function isEd25519PublicKey(value: string): boolean {
  return decodeExact(value, ED25519_PUBLIC_KEY_PATTERN, ED25519_PUBLIC_KEY_BYTES) !== null;
}

/** True only for a valid signature. Any malformed input is `false`; it never throws. */
export function verifyIncidentSignature(
  publicKey: string,
  signedText: string,
  signature: string,
): boolean {
  const signatureBytes = decodeExact(signature, ED25519_SIGNATURE_PATTERN, ED25519_SIGNATURE_BYTES);
  if (signatureBytes === null || !isEd25519PublicKey(publicKey)) return false;
  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: publicKey },
      format: 'jwk',
    });
    return verify(null, Buffer.from(signedText, 'utf8'), key, signatureBytes);
  } catch {
    return false;
  }
}
