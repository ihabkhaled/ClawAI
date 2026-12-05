import type { IncomingMessage } from 'node:http';
import { WatchdogHttpError } from '../types/http-route.types.js';

const MAX_BODY_BYTES = 64 * 1024;

/**
 * Reads and parses a request body as JSON, bounded at `MAX_BODY_BYTES` so an
 * oversized or never-ending body can't exhaust memory. A GET/DELETE with no
 * body resolves to `undefined` without reading anything.
 */
export function readJsonBody(request: IncomingMessage): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'DELETE') {
    return Promise.resolve(undefined);
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    request.on('data', (chunk: Buffer) => {
      if (settled) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        reject(
          new WatchdogHttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size'),
        );
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });

    request.on('end', () => {
      if (settled) {
        return;
      }
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new WatchdogHttpError(400, 'INVALID_JSON', 'Request body is not valid JSON'));
      }
    });

    request.on('error', (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    });
  });
}
