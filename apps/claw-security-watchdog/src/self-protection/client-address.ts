/**
 * Which address a request really came from. Through nginx the socket peer is nginx itself, so a
 * limit or ban keyed on it would hit every visitor at once, the admin included. nginx overwrites
 * `X-Real-IP` with the connection's own address, so it is believed, but only when the peer is on
 * the private network (nginx is; a direct public caller could type anything).
 * `X-Forwarded-For` is never read: its first entry is whatever the caller sent.
 */

import type { IncomingMessage } from 'node:http';

import { canonicalAddress, parseAddress } from '../ip-intel/ip-address';
import { isNonPublicAddress } from '../response/protected-addresses';

export function clientAddress(request: IncomingMessage): string {
  const peer = request.socket.remoteAddress ?? 'unknown';
  const realIp = request.headers['x-real-ip'];
  if (typeof realIp !== 'string' || !isNonPublicAddress(peer) || parseAddress(realIp) === null) {
    return peer;
  }
  return canonicalAddress(realIp);
}
