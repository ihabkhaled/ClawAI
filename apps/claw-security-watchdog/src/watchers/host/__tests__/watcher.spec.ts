import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getWatcherHeartbeatRegistry,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import { InMemoryLoginBaselineStore } from '../login-baseline';
import { HostWatcher } from '../watcher';
import { hostJson } from './detectors.spec';

const NOW = Date.parse('2026-12-06T12:00:00Z');

function row() {
  return getWatcherHeartbeatRegistry()
    .snapshot(['host'])
    .find((entry) => entry.name === 'host');
}

describe('HostWatcher (reads host.json from the collector dir)', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'claw-host-test-'));
  });
  afterEach(async () => {
    resetWatcherHeartbeatRegistry();
    await rm(dir, { recursive: true, force: true });
  });

  const write = (body: unknown): Promise<void> =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- test fixture inside a mkdtemp dir.
    writeFile(path.join(dir, 'host.json'), JSON.stringify(body));

  function make(store = new InMemoryLoginBaselineStore()) {
    const emit = vi.fn();
    const watcher = new HostWatcher({
      emit,
      config: { collectorDir: dir },
      now: () => NOW,
      generateId: () => 'id',
      loginBaseline: store,
    });
    return { watcher, emit, store };
  }

  it('idle host-collector-missing, then host-collector-stale', async () => {
    const { watcher, emit } = make();
    await watcher.poll();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-missing' });
    await write(hostJson({ collectedAt: '2026-12-06T11:50:00Z' }));
    await watcher.poll();
    expect(row()).toMatchObject({ state: 'idle', reason: 'host-collector-stale' });
    expect(emit).not.toHaveBeenCalled();
  });

  it('emits edge-triggered events with the level in the evidence', async () => {
    await write(hostJson({ disk: [{ mount: '/', usedPercent: 96 }] }));
    const { watcher, emit } = make();
    await watcher.poll();
    expect(row()).toMatchObject({ state: 'active' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      domain: 'container',
      source: 'host',
      severity: 'confirmed-threat',
      rawEvidence: { kind: 'host-disk-high', level: 'high', mount: '/' },
    });
    await write(
      hostJson({ collectedAt: '2026-12-06T11:59:55Z', disk: [{ mount: '/', usedPercent: 97 }] }),
    );
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('learns the first logins silently, then announces a new ssh source and remembers it', async () => {
    const { watcher, emit, store } = make();
    await write(hostJson({ loggedInUsers: [{ user: 'deploy', from: '203.0.113.9' }] }));
    await watcher.poll();
    expect(emit).not.toHaveBeenCalled();

    await write(
      hostJson({
        collectedAt: '2026-12-06T11:59:55Z',
        loggedInUsers: [
          { user: 'deploy', from: '203.0.113.9' },
          { user: 'root', from: '198.51.100.4' },
        ],
      }),
    );
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0].summary).toContain('ssh login from 198.51.100.4 as root');
    expect(await store.load()).toEqual(new Set(['deploy@203.0.113.9', 'root@198.51.100.4']));
  });

  it('a restart with a persisted baseline announces a source it has not seen', async () => {
    const store = new InMemoryLoginBaselineStore();
    await store.add(['deploy@203.0.113.9']);
    await write(hostJson({ loggedInUsers: [{ user: 'eve', from: '198.51.100.7' }] }));
    const { watcher, emit } = make(store);
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('a baseline that cannot be loaded alerts on every login instead of learning them silently', async () => {
    const store = new InMemoryLoginBaselineStore();
    vi.spyOn(store, 'load').mockRejectedValue(new Error('mongo down'));
    await write(hostJson({ loggedInUsers: [{ user: 'eve', from: '198.51.100.7' }] }));
    const { watcher, emit } = make(store);
    await watcher.poll();
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
