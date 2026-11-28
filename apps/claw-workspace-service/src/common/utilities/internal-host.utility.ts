import { BlockList, isIP } from 'node:net';

import {
  INTERNAL_HOST_SUFFIXES,
  INTERNAL_IPV4_SUBNETS,
  INTERNAL_IPV6_SUBNETS,
} from '../constants/abuse-report.constants';
import { isPrivateOrLoopbackHost } from './url-safety.utility';

/**
 * The host of a raw URL when it names something inside a network, else null. Syntax only (no DNS),
 * used to tell a probe from a typo when a user's URL has already been refused (ADR-233): a
 * metadata, loopback or private address in any notation the URL parser accepts, a single-label
 * service name (`http://claw-auth-service:4001`) or an internal suffix. The scheme, port and
 * userinfo are ignored. A public host, and a string that is no URL, answer null.
 */
export function internalHostOf(rawUrl: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (hostname === '') {
    return null;
  }
  const bare =
    hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  if (isIP(bare) !== 0) {
    return isInternalAddress(bare) ? hostname : null;
  }
  const trimmed = bare.endsWith('.') ? bare.slice(0, -1) : bare;
  const inside =
    isPrivateOrLoopbackHost(trimmed) ||
    !trimmed.includes('.') ||
    INTERNAL_HOST_SUFFIXES.some((suffix) => trimmed.endsWith(suffix));
  return inside ? hostname : null;
}

function isInternalAddress(address: string): boolean {
  const list = new BlockList();
  const family = isIP(address) === 4 ? 'ipv4' : 'ipv6';
  const subnets = family === 'ipv4' ? INTERNAL_IPV4_SUBNETS : INTERNAL_IPV6_SUBNETS;
  for (const [network, prefix] of subnets) {
    list.addSubnet(network, prefix, family);
  }
  return list.check(address, family);
}
