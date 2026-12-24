import type { DeadlineServer } from '../types/body-read-deadline.types';

/**
 * A client that opens a request and then sends its body one byte at a time must lose the connection (threat F07, ADV-056).
 * Node's `requestTimeout` is the whole time allowed to receive a request, headers and body; `headersTimeout` may never be
 * longer than it. nginx has its own `client_body_timeout` in front: this is the service's own limit if nginx is bypassed.
 */
export function applyBodyReadDeadline(server: DeadlineServer, seconds: number): void {
  const milliseconds = Math.max(1, Math.floor(seconds)) * 1000;
  server.requestTimeout = milliseconds;
  server.headersTimeout = Math.min(server.headersTimeout, milliseconds);
}

/** `getHttpServer()` is untyped; this says whether it is the Node server whose two timeouts can be set. */
export function isDeadlineServer(value: unknown): value is DeadlineServer {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestTimeout' in value &&
    typeof value.requestTimeout === 'number' &&
    'headersTimeout' in value &&
    typeof value.headersTimeout === 'number'
  );
}
