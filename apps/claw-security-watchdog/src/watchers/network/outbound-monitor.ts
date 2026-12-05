import { isPrivateNetworkAddress, parseAddressPort } from './net-utils';
import type { CommandRunner, OutboundConnection } from './types';

/**
 * Parses `ss -tn` run inside one container into its established connections,
 * dropping anything whose peer is inside the host's own private/container network
 * (that is not egress — see `isPrivateNetworkAddress`).
 */
export function parseEstablishedConnections(
  containerName: string,
  ssOutput: string,
): OutboundConnection[] {
  const connections: OutboundConnection[] = [];
  const lines = ssOutput.split('\n').slice(1); // header row
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('ESTAB')) {
      continue;
    }
    const columns = line.split(/\s+/);
    const peerAddressPort = columns[4];
    if (!peerAddressPort) {
      continue;
    }
    const parsed = parseAddressPort(peerAddressPort);
    if (!parsed || isPrivateNetworkAddress(parsed.address)) {
      continue;
    }
    connections.push({
      containerName,
      remoteAddress: parsed.address,
      remotePort: parsed.port,
      protocol: 'tcp',
    });
  }
  return connections;
}

/** Runs `docker exec <container> ss -tn` for each monitored container through the injected runner. */
export async function listContainerOutboundConnections(
  run: CommandRunner,
  containerNames: readonly string[],
): Promise<OutboundConnection[]> {
  const connections: OutboundConnection[] = [];
  for (const containerName of containerNames) {
    const result = await run('docker', ['exec', containerName, 'ss', '-tn']);
    if (result.exitCode !== 0) {
      continue; // container gone/unreachable — not this watcher's concern
    }
    connections.push(...parseEstablishedConnections(containerName, result.stdout));
  }
  return connections;
}
