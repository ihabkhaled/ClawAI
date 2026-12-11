/* eslint-disable security/detect-non-literal-fs-filename -- temp directories only. */
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminAddressTracker } from '../admin-address-tracker';
import { FakeAdminStore } from './support/fakes';

const NOW = Date.parse('2026-12-11T12:00:00Z');

const accessLine = (address: string, requestPath: string, status = 200, day = '11'): string =>
  `${address} - - [${day}/Dec/2026:11:00:00 +0000] "GET ${requestPath} HTTP/1.1" ${status} 512 "-" "Mozilla/5.0"`;

describe('AdminAddressTracker', () => {
  let tracker: AdminAddressTracker | null = null;
  afterEach(() => tracker?.stop());

  const start = async (current: string[], rotated: string[] = []): Promise<FakeAdminStore> => {
    const dir = await mkdtemp(path.join(tmpdir(), 'watchdog-admin-'));
    const log = path.join(dir, 'access.log');
    await writeFile(log, `${current.join('\n')}\n`);
    if (rotated.length > 0) await writeFile(`${log}.1`, `${rotated.join('\n')}\n`);
    const store = new FakeAdminStore();
    tracker = new AdminAddressTracker({
      accessLogPaths: [log],
      authLogPaths: [],
      store,
      now: () => NOW,
    });
    await tracker.start();
    return store;
  };

  it('learns admin addresses already in the log and the rotated one before it is ready', async () => {
    const store = await start(
      [accessLine('11.1.1.1', '/api/v1/admin/users')],
      [accessLine('11.2.2.2', '/api/v1/admin/plans')],
    );
    expect(tracker?.isReady()).toBe(true);
    expect([...store.seen.keys()].sort()).toEqual(['11.1.1.1', '11.2.2.2']);
  });

  it('ignores refusals, other routes, old lines and an attack that got a 200', async () => {
    const store = await start([
      accessLine('11.3.3.3', '/api/v1/admin/users', 401),
      accessLine('11.4.4.4', '/api/v1/chat-threads'),
      accessLine('11.5.5.5', '/api/v1/admin/users', 200, '01'),
      accessLine('11.6.6.6', '/api/v1/admin/files?path=../../../../etc/passwd'),
    ]);
    expect(store.seen.size).toBe(0);
  });

  it('learns an accepted ssh sign-in', async () => {
    const store = await start([accessLine('11.4.4.4', '/')]);
    tracker?.observeAuth(
      'Dec 11 11:00:00 host sshd[1]: Accepted publickey for ops from 11.7.7.7 port 5000 ssh2',
    );
    await tracker?.settled();
    expect(store.seen.has('11.7.7.7')).toBe(true);
  });

  it('is not ready while an admin address cannot be saved', async () => {
    const store = await start([accessLine('11.4.4.4', '/')]);
    store.failing = true;
    tracker?.observeAccess(accessLine('11.8.8.8', '/api/v1/admin/users'));
    await tracker?.settled();
    expect(tracker?.isReady()).toBe(false);
    store.failing = false;
    tracker?.observeAccess(accessLine('11.8.8.8', '/api/v1/admin/users'));
    await tracker?.settled();
    expect(tracker?.isReady()).toBe(true);
  });

  it('is never ready without a readable access log', async () => {
    tracker = new AdminAddressTracker({
      accessLogPaths: ['/nonexistent/access.log'],
      authLogPaths: [],
      store: new FakeAdminStore(),
    });
    await tracker.start();
    expect(tracker.isReady()).toBe(false);
  });

  it('gets ready, and has read the admins, once a log that was missing at start appears', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'watchdog-admin-'));
    const log = path.join(dir, 'access.log');
    const store = new FakeAdminStore();
    tracker = new AdminAddressTracker({
      accessLogPaths: [log],
      authLogPaths: [],
      store,
      now: () => NOW,
      retryMs: 20,
    });
    await tracker.start();
    expect(tracker.isReady()).toBe(false);

    await writeFile(log, `${accessLine('11.9.9.9', '/api/v1/admin/users')}\n`);
    await vi.waitFor(() => expect(tracker?.isReady()).toBe(true));
    expect(store.seen.has('11.9.9.9')).toBe(true);
  });
});
