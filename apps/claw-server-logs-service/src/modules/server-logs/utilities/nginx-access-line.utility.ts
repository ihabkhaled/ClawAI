import { NGINX_REQUEST_ID } from '../constants/container-log.constants';
import { NGINX_STATUS_PATTERN } from '../constants/log-window-fields.constants';
import type { NginxAccessFields } from '../types/log-window.types';
import { toSafeIp } from './log-window-fields.utility';

/**
 * The fields of an nginx access line (`claw_edge` and its siblings, or the older
 * `combined`). The values are still attacker-written: check each one before use.
 *
 * Read by position: nginx escapes every quote a client sends, so the first quote
 * always opens the request. A line clipped at ingest keeps what it still holds.
 */
export function parseNginxAccessLine(line: string): NginxAccessFields {
  const open = line.indexOf('"');
  const head = line.slice(0, Math.max(open, 0));
  const ip = toSafeIp(head.slice(0, head.indexOf(' ')));
  // An error-log line has no `<ip> - <user> [<time>] ` head.
  if (ip === undefined || !head.startsWith(`${ip} - `) || !head.endsWith('] ')) {
    return {};
  }
  const close = line.indexOf('"', open + 1);
  const request = line.slice(open + 1, close < 0 ? line.length : close);
  const [method, target] = request.split(' ', 2);
  const status = close < 0 ? undefined : NGINX_STATUS_PATTERN.exec(line.slice(close + 1))?.[1];
  return {
    ip,
    method,
    route: target,
    statusCode: status === undefined ? undefined : Number(status),
    requestId: NGINX_REQUEST_ID.exec(line)?.[1],
  };
}
