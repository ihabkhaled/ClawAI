import type { Request } from 'express';

import {
  ED25519_SIGNATURE_PATTERN,
  INCIDENT_KEY_ID_HEADER,
  INCIDENT_KEY_ID_PATTERN,
  INCIDENT_NONCE_HEADER,
  INCIDENT_NONCE_PATTERN,
  INCIDENT_SIGNATURE_HEADER,
  INCIDENT_TIMESTAMP_HEADER,
  INCIDENT_TIMESTAMP_PATTERN,
} from '../../incidents/constants/incident-signature.constants';
import type { IncidentSignatureHeaders } from '../../incidents/types/incident-signature.types';
import { IDENTITY_ENCODING, MS_PER_SECOND } from '../constants/incident-ingest.constants';
import type { IncidentIngestRequest } from '../types/incident-ingest.types';

export function toIngestRequest(userId: string, request: Request): IncidentIngestRequest {
  const body: unknown = request.body;
  return {
    userId,
    method: request.method,
    originalUrl: request.originalUrl,
    headers: request.headers,
    socketAddress: request.socket.remoteAddress,
    body,
  };
}

/** A header sent once that matches its pattern. Node joins a repeated one with a comma, which no pattern allows. */
function matchingHeader(
  headers: ReadonlyMap<string, string | string[] | undefined>,
  name: string,
  pattern: RegExp,
): string | null {
  const value = headers.get(name);
  return typeof value === 'string' && pattern.test(value) ? value : null;
}

/** All four headers in their exact form, or null. */
export function readSignatureHeaders(
  headers: IncidentIngestRequest['headers'],
): IncidentSignatureHeaders | null {
  const sent = new Map(Object.entries(headers));
  const keyId = matchingHeader(sent, INCIDENT_KEY_ID_HEADER, INCIDENT_KEY_ID_PATTERN);
  const timestamp = matchingHeader(sent, INCIDENT_TIMESTAMP_HEADER, INCIDENT_TIMESTAMP_PATTERN);
  const nonce = matchingHeader(sent, INCIDENT_NONCE_HEADER, INCIDENT_NONCE_PATTERN);
  const signature = matchingHeader(sent, INCIDENT_SIGNATURE_HEADER, ED25519_SIGNATURE_PATTERN);
  return keyId === null || timestamp === null || nonce === null || signature === null
    ? null
    : { keyId, timestamp, nonce, signature };
}

export function isFreshTimestamp(timestamp: string, nowMs: number, skewSeconds: number): boolean {
  return Math.abs(nowMs / MS_PER_SECOND - Number(timestamp)) <= skewSeconds;
}

/**
 * The received bytes, or null when the body is not uncompressed JSON. The parser already refuses compressed bodies;
 * this repeats it so a change there cannot let a small body expand past the cap.
 */
export function readRawBody(request: IncidentIngestRequest): Buffer | null {
  const encoding = request.headers['content-encoding'];
  const isPlain = encoding === undefined || encoding === IDENTITY_ENCODING;
  return isPlain && Buffer.isBuffer(request.body) ? request.body : null;
}
