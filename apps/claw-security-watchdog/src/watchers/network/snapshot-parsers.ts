import { isRecord } from './collector-reader';
import { isLoopbackAddress, isPrivateNetworkAddress } from './net-utils';
import type { JailStatus, OutboundConnection } from './types';

export interface NetworkSnapshot {
  /** TCP listen ports with the address they are bound to (loopback filtering happens in the scanner helpers). */
  listening: Array<{ address: string; port: number; process: string | null }>;
  connections: OutboundConnection[];
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** `network.json` -> the TCP sockets and the container connections. Malformed rows are dropped, never thrown on. */
export function parseNetworkSnapshot(data: Record<string, unknown>): NetworkSnapshot {
  const listening: NetworkSnapshot['listening'] = [];
  for (const row of Array.isArray(data['listening']) ? data['listening'] : []) {
    if (!isRecord(row) || row['proto'] !== 'tcp') continue;
    const port = num(row['port']);
    const address = row['localAddress'];
    const owner = typeof row['process'] === 'string' ? row['process'] : null;
    if (port !== null && typeof address === 'string') {
      listening.push({ address, port, process: owner });
    }
  }
  const connections: OutboundConnection[] = [];
  for (const row of Array.isArray(data['outbound']) ? data['outbound'] : []) {
    if (!isRecord(row)) continue;
    // Host processes (no `container`) are not subject to the per-container egress allow-list.
    const container = row['container'];
    const remotePort = num(row['remotePort']);
    const remoteAddress = row['remoteAddress'];
    if (typeof container !== 'string' || remotePort === null || typeof remoteAddress !== 'string') {
      continue;
    }
    if (isPrivateNetworkAddress(remoteAddress)) continue;
    connections.push({ containerName: container, remoteAddress, remotePort, protocol: 'tcp' });
  }
  return { listening, connections };
}

/** `fail2ban.json` -> jail statuses, or null when the file is not a jail list. */
export function parseFail2banSnapshot(data: Record<string, unknown>): JailStatus[] | null {
  const jails = data['jails'];
  if (!Array.isArray(jails)) return null;
  const result: JailStatus[] = [];
  for (const row of jails) {
    if (!isRecord(row) || typeof row['name'] !== 'string') continue;
    const banned = Array.isArray(row['bannedIPs'])
      ? row['bannedIPs'].filter((ip): ip is string => typeof ip === 'string')
      : [];
    result.push({
      jail: row['name'],
      currentlyFailed: num(row['currentlyFailed']) ?? 0,
      totalFailed: num(row['totalFailed']) ?? 0,
      currentlyBanned: num(row['currentlyBanned']) ?? 0,
      totalBanned: num(row['totalBanned']) ?? 0,
      bannedIPs: banned,
    });
  }
  return result;
}

/** A loopback-only bind (127.x, ::1) is not reachable from outside the host and is never flagged. */
export function getPubliclyListeningPorts(listening: NetworkSnapshot['listening']): number[] {
  const ports = new Set<number>();
  for (const socket of listening) {
    if (!isLoopbackAddress(socket.address)) ports.add(socket.port);
  }
  return [...ports].sort((a, b) => a - b);
}

/** The distinct owners of a port's non-loopback sockets; null stands for "owner unknown". */
export function getPublicPortOwners(
  listening: NetworkSnapshot['listening'],
  port: number,
): Array<string | null> {
  const owners = listening
    .filter((socket) => socket.port === port && !isLoopbackAddress(socket.address))
    .map((socket) => socket.process);
  return [...new Set(owners)];
}
