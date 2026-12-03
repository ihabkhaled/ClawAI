import type { Request } from 'express';
import { SCAN_STREAM_ROUTE_PATH } from '../../modules/files/constants/scan-stream.constants';

/**
 * True for a request to the stream scan route: its body is raw bytes piped to clamd, never parsed and never
 * held whole, so neither the JSON parser nor the request-body budget may touch it. Judged on the normalised path
 * (Express routes `/Scan-Stream/` to the same handler as `/scan-stream`).
 */
export function isScanStreamRequest(request: Pick<Request, 'method' | 'path'>): boolean {
  return (
    request.method === 'POST' &&
    request.path.toLowerCase().replace(/\/+$/, '') === SCAN_STREAM_ROUTE_PATH
  );
}
