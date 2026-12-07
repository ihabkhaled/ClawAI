import { lookup } from 'node:dns/promises';

import { setBounded } from '../bounded-map';

import { SERVICE_EGRESS_HOSTS, SERVICE_EGRESS_PORT } from './egress-hosts.config';
import type { OutboundConnection } from './types';

export type HostResolver = (hostname: string) => Promise<string[]>;

const DNS_TIMEOUT_MS = 3_000;
const MAX_IPS_PER_HOST = 256;
const IP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveWithDns(hostname: string): Promise<string[]> {
  const timeout = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('dns lookup timed out')), DNS_TIMEOUT_MS).unref();
  });
  const answers = await Promise.race([lookup(hostname, { all: true }), timeout]);
  return answers.map((answer) => answer.address);
}

function plainAddress(address: string): string {
  return address.toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
}

/**
 * Remembers every address the allowed hostnames resolved to (bounded, a day at most), because the
 * providers rotate answers and a connection may use an earlier one. A hostname that does not resolve
 * on this pass allows nothing: an unknown destination is reported.
 */
export class EgressAllowCache {
  private readonly seenByHost = new Map<string, Map<string, number>>();
  private resolvedNow: ReadonlySet<string> = new Set();

  async refresh(resolve: HostResolver, nowMs: number): Promise<void> {
    const hosts = [...new Set([...SERVICE_EGRESS_HOSTS.values()].flat())];
    const resolved = new Set<string>();
    await Promise.all(
      hosts.map(async (host) => {
        try {
          const addresses = await resolve(host);
          if (addresses.length === 0) return;
          this.remember(host, addresses, nowMs);
          resolved.add(host);
        } catch {
          // Unresolved: stays out of `resolved`, so its connections are reported.
        }
      }),
    );
    this.resolvedNow = resolved;
  }

  allows(connection: OutboundConnection): boolean {
    if (connection.remotePort !== SERVICE_EGRESS_PORT) return false;
    const address = plainAddress(connection.remoteAddress);
    return (SERVICE_EGRESS_HOSTS.get(connection.containerName) ?? []).some(
      (host) => this.resolvedNow.has(host) && this.seenByHost.get(host)?.has(address) === true,
    );
  }

  private remember(host: string, addresses: readonly string[], nowMs: number): void {
    const seen = this.seenByHost.get(host) ?? new Map<string, number>();
    for (const address of addresses) {
      setBounded(seen, plainAddress(address), nowMs, MAX_IPS_PER_HOST);
    }
    for (const [address, at] of seen) {
      if (nowMs - at > IP_MAX_AGE_MS) seen.delete(address);
    }
    this.seenByHost.set(host, seen);
  }
}
