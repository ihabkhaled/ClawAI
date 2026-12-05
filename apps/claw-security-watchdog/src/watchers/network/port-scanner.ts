import { isLoopbackAddress, parseAddressPort } from './net-utils';
import type { CommandRunner } from './types';

export interface ListeningSocket {
  address: string;
  port: number;
}

/** Parses `ss -ltn` output into every LISTEN socket (local address:port only). */
export function parseListeningSockets(ssOutput: string): ListeningSocket[] {
  const sockets: ListeningSocket[] = [];
  const lines = ssOutput.split('\n').slice(1); // header row
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('LISTEN')) {
      continue;
    }
    const columns = line.split(/\s+/);
    const localAddressPort = columns[3];
    if (!localAddressPort) {
      continue;
    }
    const parsed = parseAddressPort(localAddressPort);
    if (parsed) {
      sockets.push(parsed);
    }
  }
  return sockets;
}

/** A loopback-only bind (127.x, ::1) is not reachable from outside the host — never flagged. */
export function getPubliclyListeningPorts(sockets: readonly ListeningSocket[]): number[] {
  const ports = new Set<number>();
  for (const socket of sockets) {
    if (!isLoopbackAddress(socket.address)) {
      ports.add(socket.port);
    }
  }
  return [...ports].sort((a, b) => a - b);
}

/** Runs `ss -ltn` through the injected runner and returns the publicly-reachable ports. */
export async function scanListeningPorts(run: CommandRunner): Promise<number[]> {
  const result = await run('ss', ['-ltn']);
  if (result.exitCode !== 0) {
    return [];
  }
  return getPubliclyListeningPorts(parseListeningSockets(result.stdout));
}
