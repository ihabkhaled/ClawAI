import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { BlockList, isIP } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';

import {
  isPublicIpAddress,
  unbracketHost,
} from '../../../common/utilities/network-address.utility';
import {
  EGRESS_AUTHORITY_PATTERN,
  EGRESS_HOP_BY_HOP_HEADERS,
  EGRESS_MAX_AUTHORITY_CHARS,
  EGRESS_MAX_TARGET_CHARS,
} from '../constants/egress.constants';
import type { EgressLocalNetwork, EgressTarget } from '../types/egress.types';

/** The destination of a CONNECT line, or null when it is not a plain `host:port`. */
export function parseConnectTarget(authority: string): EgressTarget | null {
  if (authority.length > EGRESS_MAX_AUTHORITY_CHARS) return null;
  const match = EGRESS_AUTHORITY_PATTERN.exec(authority);
  if (!match) return null;
  const [, rawHost = '', rawPort = ''] = match;
  const port = Number(rawPort);
  if (port < 1 || port > 65_535) return null;
  try {
    return { host: unbracketHost(new URL(`http://${rawHost}/`).hostname), port };
  } catch {
    return null;
  }
}

/**
 * The URL of a forwarded (non-CONNECT) request: an absolute `http://` URL without credentials.
 * A path-only request line (somebody treating the proxy as a web server) is null.
 */
export function parseForwardTarget(requestTarget: string): URL | null {
  if (requestTarget.length > EGRESS_MAX_TARGET_CHARS) return null;
  if (!requestTarget.slice(0, 7).toLowerCase().startsWith('http://')) return null;
  try {
    const url = new URL(requestTarget);
    return url.username === '' && url.password === '' && url.hostname !== '' ? url : null;
  } catch {
    return null;
  }
}

/** The subnets this process's own interfaces sit on, loopback included. */
export function localNetworks(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces(),
): EgressLocalNetwork[] {
  return Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .flatMap((entry) => {
      const [address, prefix] = (entry.cidr ?? '').split('/');
      if (address === undefined || prefix === undefined) return [];
      const family = isIP(address) === 6 ? ('ipv6' as const) : ('ipv4' as const);
      return [{ address, prefix: Number(prefix), family }];
    });
}

function blockList(networks: readonly EgressLocalNetwork[]): BlockList {
  const list = new BlockList();
  for (const { address, prefix, family } of networks) list.addSubnet(address, prefix, family);
  return list;
}

/**
 * The address rule of the guard. An address passes only when it is public by the shared rule AND
 * not on a network this container is attached to (the Docker network, whatever range it was given).
 */
export function createEgressAddressRule(
  networks: readonly EgressLocalNetwork[],
): (address: string) => boolean {
  const local = blockList(networks);
  return (address: string): boolean =>
    isPublicIpAddress(address) && !local.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/** The headers of a hop without the ones that only meant something to that hop. */
export function endToEndHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const named = new Set(
    String(headers.connection ?? '')
      .split(',')
      .map((name) => name.trim().toLowerCase()),
  );
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) => !EGRESS_HOP_BY_HOP_HEADERS.has(name) && !named.has(name),
    ),
  );
}
