import { describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../shared/event-bus';
import type { OutboundConnection } from '../../watchers/network/types';
import type { OutboundDestination, OutboundStore } from '../outbound/outbound-store';
import { ATTACK_TO_EGRESS_WINDOW_MS, OutboundWatch } from '../outbound/outbound-watch';
import { RecentAttacks } from '../outbound/recent-attacks';
import { NOW, VISITOR } from './fixtures';

class MemoryOutbound implements OutboundStore {
  learned = true;
  readonly destinations = new Map<string, OutboundDestination>();

  async isLearned(): Promise<boolean> {
    return this.learned;
  }

  async markLearned(): Promise<void> {
    this.learned = true;
  }

  async has(id: string): Promise<boolean> {
    return this.destinations.has(id);
  }

  async add(destination: OutboundDestination): Promise<void> {
    this.destinations.set(destination._id, destination);
  }
}

const connection: OutboundConnection = {
  containerName: 'claw-chat-service',
  remoteAddress: '198.51.100.20',
  remotePort: 4444,
  protocol: 'tcp',
};

async function look(
  store: OutboundStore,
  attackAgoMs: number | null,
  connections: OutboundConnection[] = [connection],
): Promise<WatchdogEvent[]> {
  const attacks = new RecentAttacks();
  if (attackAgoMs !== null) {
    attacks.note({ atMs: NOW - attackAgoMs, address: VISITOR, method: 'GET', path: '/api/v1/x' });
  }
  const events: WatchdogEvent[] = [];
  await new OutboundWatch(store, attacks).observe(connections, NOW, (event) => events.push(event));
  return events;
}

describe('OutboundWatch', () => {
  it('alerts on a new host shortly after an attack', async () => {
    expect(await look(new MemoryOutbound(), 60_000)).toMatchObject([
      {
        domain: 'network',
        severity: 'confirmed-threat',
        rawEvidence: { kind: 'egress-after-attack', attackAddress: VISITOR },
      },
    ]);
  });

  it('stays quiet without an attack, or after an old one', async () => {
    expect(await look(new MemoryOutbound(), null)).toEqual([]);
    expect(await look(new MemoryOutbound(), ATTACK_TO_EGRESS_WINDOW_MS + 1)).toEqual([]);
  });

  it('stays quiet about a host it has seen before', async () => {
    const store = new MemoryOutbound();
    await look(store, null);
    expect(await look(store, 1_000)).toEqual([]);
  });

  it('only learns on its first look', async () => {
    const store = new MemoryOutbound();
    store.learned = false;
    expect(await look(store, 1_000)).toEqual([]);
    expect(store.learned).toBe(true);
    expect(store.destinations.size).toBe(1);
  });

  it('ignores our own network', async () => {
    const internal = { ...connection, remoteAddress: '172.18.0.4' };
    expect(await look(new MemoryOutbound(), 1_000, [internal])).toEqual([]);
  });

  it('never fails the network check when storage is down', async () => {
    const broken = new MemoryOutbound();
    broken.has = async (): Promise<boolean> => {
      throw new Error('mongo down');
    };
    expect(await look(broken, 1_000)).toEqual([]);
  });
});
