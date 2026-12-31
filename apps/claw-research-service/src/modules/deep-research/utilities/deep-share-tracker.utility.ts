import { createHash } from 'node:crypto';

/** One counter for each link, whoever reads it. The token itself is never a key. */
export function shareLinkTracker(request: Record<string, unknown>): Promise<string> {
  const body = request['body'] as { token?: unknown } | undefined;
  const token = typeof body?.token === 'string' ? body.token : '';
  return Promise.resolve(createHash('sha256').update(token).digest('hex'));
}
