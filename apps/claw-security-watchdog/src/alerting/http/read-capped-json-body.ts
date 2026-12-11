import type { IncomingMessage } from 'node:http';

import { HttpError } from './http-error';

const MAX_BYTES = 4 * 1024;

/**
 * A small JSON body. An oversized one is drained and dropped rather than the socket destroyed, so the
 * caller still gets the 413.
 */
export async function readCappedJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size');
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
}
