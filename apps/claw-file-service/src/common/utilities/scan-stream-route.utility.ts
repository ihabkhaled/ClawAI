import type { Request } from 'express';
import { STREAM_ROUTE_PATHS } from '../../modules/files/constants/scan-stream.constants';

/**
 * True for a request to a stream route (the scan stream and the generated-video store): its body is raw bytes piped to clamd, never parsed and never
 * held whole, so neither the JSON parser nor the request-body budget may touch it. Judged on the normalised path
 * (Express routes `/Scan-Stream/` to the same handler as `/scan-stream`).
 */
export function isScanStreamRequest(request: Pick<Request, 'method' | 'path'>): boolean {
  return (
    request.method === 'POST' &&
    STREAM_ROUTE_PATHS.includes(request.path.toLowerCase().replace(/\/+$/, ''))
  );
}
