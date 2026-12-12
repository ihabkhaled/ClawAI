import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createLease, LeaseError, parseServices } from '../slice/lib/lease-core.mjs';
import { parseDuration, pidAlive } from '../slice/lib/queue-fs.mjs';
import { main as leaseMain } from '../slice/lease.mjs';

const LEASE_CLI = fileURLToPath(new URL('../slice/lease.mjs', import.meta.url));
const MIN = 60_000;

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'claw-slice-lease-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A lease on a fake clock that advances only when the test (or a waiter's sleep) says so. */
function fakeLease(dir, { alive } = {}) {
  const clock = { now: 1_800_000_000_000 };
  const lease = createLease({
    dir: join(dir, 'lease'),
    now: () => clock.now,
    pidAlive: alive ?? (() => true),
    sleep: async (ms) => {
      clock.now += ms;
      await new Promise((resolve) => setImmediate(resolve));
    },
  });
  return { lease, clock };
}

const cli = (env, ...args) =>
  spawnSync(process.execPath, [LEASE_CLI, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });

async function rejectsWith(promiseOrFn, kind, code) {
  await assert.rejects(Promise.resolve().then(promiseOrFn), (error) => {
    assert.ok(error instanceof LeaseError, String(error));
    assert.equal(error.kind, kind);
    assert.equal(error.code, code);
    return true;
  });
}

test('acquire records the slice, services and expiry; status reports them', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    const held = await lease.acquire({
      slice: 's1',
      ttlMs: 30 * MIN,
      services: ['chat-service', 'frontend'],
    });
    assert.equal(held.expiresAt, clock.now + 30 * MIN);
    const status = lease.status();
    assert.equal(status.status, 'active');
    assert.equal(status.lease.slice, 's1');
    assert.deepEqual(status.lease.services, ['chat-service', 'frontend']);
  } finally {
    cleanup();
  }
});

test('the same slice acquiring twice is refused, even when it would be allowed to wait', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir);
    await lease.acquire({ slice: 's1', ttlMs: MIN });
    await rejectsWith(() => lease.acquire({ slice: 's1', ttlMs: MIN }), 'already-held', 3);
    await rejectsWith(
      () => lease.acquire({ slice: 's1', ttlMs: MIN, wait: false }),
      'already-held',
      3,
    );
  } finally {
    cleanup();
  }
});

test('another slice is refused at once with --no-wait while the lease is held', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir);
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN });
    await rejectsWith(() => lease.acquire({ slice: 's2', ttlMs: MIN, wait: false }), 'held', 3);
    assert.deepEqual(lease.readWaiters(), [], 'a refused --no-wait leaves no waiter');
  } finally {
    cleanup();
  }
});

test('an expired lease is reclaimed by the next acquire; an unexpired one is not', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN });
    clock.now += 10 * MIN - 1;
    assert.equal(lease.status().status, 'active');
    await rejectsWith(() => lease.acquire({ slice: 's2', ttlMs: MIN, wait: false }), 'held', 3);
    clock.now += 1;
    assert.equal(lease.status().status, 'expired');
    const taken = await lease.acquire({ slice: 's2', ttlMs: MIN, wait: false });
    assert.equal(taken.slice, 's2');
    assert.equal(lease.status().lease.slice, 's2');
  } finally {
    cleanup();
  }
});

test('a lease whose recorded owner process died is reclaimed before its TTL', async () => {
  const { dir, cleanup } = scratch();
  try {
    const dead = new Set();
    const { lease } = fakeLease(dir, { alive: (pid) => !dead.has(pid) });
    await lease.acquire({ slice: 's1', ttlMs: 45 * MIN, ownerPid: 4242 });
    await rejectsWith(() => lease.acquire({ slice: 's2', ttlMs: MIN, wait: false }), 'held', 3);
    dead.add(4242);
    assert.equal(lease.status().status, 'orphaned');
    assert.equal((await lease.acquire({ slice: 's2', ttlMs: MIN, wait: false })).slice, 's2');
  } finally {
    cleanup();
  }
});

test('a lease without an owner pid is only ever ended by TTL or release', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir, { alive: () => false });
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN, wait: false });
    assert.equal(lease.status().status, 'active');
  } finally {
    cleanup();
  }
});

test('renew extends from now; another slice cannot renew', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN, services: ['frontend'] });
    clock.now += 6 * MIN;
    const renewed = lease.renew('s1');
    assert.equal(renewed.expiresAt, clock.now + 10 * MIN);
    assert.deepEqual(renewed.services, ['frontend'], 'renew keeps what was declared');
    assert.equal(lease.renew('s1', 60 * MIN).expiresAt, clock.now + 60 * MIN);
    assert.throws(
      () => lease.renew('s2'),
      (e) => e instanceof LeaseError && e.code === 3,
    );
  } finally {
    cleanup();
  }
});

test('release: owner releases, a stranger is refused unless forced, nothing held is a no-op', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir);
    assert.deepEqual(lease.release('s1'), { released: false, reason: 'not-held' });
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN });
    assert.throws(
      () => lease.release('s2'),
      (e) => e instanceof LeaseError && e.kind === 'not-yours',
    );
    assert.equal(lease.status().status, 'active');
    assert.equal(lease.release('s2', { force: true }).forced, true);
    assert.equal(lease.status().status, 'none');
    await lease.acquire({ slice: 's1', ttlMs: 10 * MIN });
    assert.equal(lease.release('s1').released, true);
    assert.equal(lease.status().status, 'none');
  } finally {
    cleanup();
  }
});

test('waiters are served first come, first served', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    await lease.acquire({ slice: 'holder', ttlMs: 20 * MIN });
    const order = [];
    const wait = (slice) =>
      lease.acquire({ slice, ttlMs: 20 * MIN, pollMs: 1000 }).then((held) => {
        order.push(slice);
        lease.release(slice);
        return held;
      });
    const a = wait('a');
    clock.now += 50;
    const b = wait('b');
    clock.now += 50;
    const c = wait('c');
    assert.equal(lease.readWaiters().length, 3);
    lease.release('holder');
    await Promise.all([a, b, c]);
    assert.deepEqual(order, ['a', 'b', 'c']);
    assert.deepEqual(lease.readWaiters(), []);
  } finally {
    cleanup();
  }
});

test('a --no-wait acquire does not jump ahead of waiting slices', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir);
    await lease.acquire({ slice: 'holder', ttlMs: 20 * MIN });
    const waiting = lease.acquire({ slice: 'queued', ttlMs: MIN, pollMs: 1000 });
    lease.release('holder');
    await rejectsWith(() => lease.acquire({ slice: 'cutter', ttlMs: MIN, wait: false }), 'held', 3);
    assert.equal((await waiting).slice, 'queued');
  } finally {
    cleanup();
  }
});

test('waiting stops at 60 minutes with a wait-cap error, whatever cap is requested', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    // an 8h lease cannot expire during the wait, so only the waiter's cap can end it
    await lease.acquire({ slice: 'holder', ttlMs: 8 * 60 * MIN });
    const started = clock.now;
    await rejectsWith(
      () => lease.acquire({ slice: 'late', ttlMs: MIN, pollMs: 5 * MIN, waitCapMs: 99 * 60 * MIN }),
      'wait-cap',
      4,
    );
    assert.ok(clock.now - started >= 60 * MIN);
    assert.ok(clock.now - started <= 65 * MIN, `waited ${(clock.now - started) / MIN} min`);
    assert.deepEqual(lease.readWaiters(), [], 'the waiter left no file behind');
  } finally {
    cleanup();
  }
});

test('waiters of a dead process are dropped so they cannot block the line', async () => {
  const { dir, cleanup } = scratch();
  try {
    const dead = new Set();
    const { lease } = fakeLease(dir, { alive: (pid) => !dead.has(pid) });
    mkdirSync(join(dir, 'lease', 'waiters'), { recursive: true });
    writeFileSync(
      join(dir, 'lease', 'waiters', '000000000000001-9-ghost.json'),
      JSON.stringify({ pid: 999_999, slice: 'ghost', queuedAt: 1 }),
    );
    dead.add(999_999);
    assert.deepEqual(lease.readWaiters(), []);
    assert.equal((await lease.acquire({ slice: 's1', ttlMs: MIN, wait: false })).slice, 's1');
  } finally {
    cleanup();
  }
});

test('input validation: slice names, ttl bounds, service names', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease } = fakeLease(dir);
    await rejectsWith(() => lease.acquire({ slice: '../evil', ttlMs: MIN }), 'input', 1);
    await rejectsWith(() => lease.acquire({ slice: '', ttlMs: MIN }), 'input', 1);
    await rejectsWith(() => lease.acquire({ slice: 'ok', ttlMs: 9 * 60 * MIN }), 'input', 1);
    await rejectsWith(() => lease.acquire({ slice: 'ok', ttlMs: 10 }), 'input', 1);
    assert.throws(() => parseServices('Chat Service'), LeaseError);
    assert.throws(() => parseServices('a,../b'), LeaseError);
    assert.deepEqual(parseServices('chat-service, frontend,frontend'), [
      'chat-service',
      'frontend',
    ]);
    assert.deepEqual(parseServices(undefined), []);
    assert.equal(parseDuration('45m'), 45 * MIN);
    assert.equal(parseDuration('90s'), 90_000);
    assert.equal(parseDuration('2h'), 120 * MIN);
    assert.equal(parseDuration('30'), 30 * MIN);
    assert.equal(parseDuration('soon'), null);
  } finally {
    cleanup();
  }
});

test('a half-written or corrupt lease file is never treated as free for long', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    await lease.acquire({ slice: 's1', ttlMs: MIN });
    writeFileSync(join(dir, 'lease', 'lease.json'), '{"slice":');
    const realNow = Date.now();
    clock.now = realNow; // file mtime is real time, so the injected clock must agree
    await rejectsWith(() => lease.acquire({ slice: 's2', ttlMs: MIN, wait: false }), 'held', 3);
    clock.now = realNow + 60_000;
    assert.equal((await lease.acquire({ slice: 's2', ttlMs: MIN, wait: false })).slice, 's2');
  } finally {
    cleanup();
  }
});

// ── CLI, real processes ───────────────────────────────────────────────────

test('CLI: acquire prints the services note, a second slice is refused (3), release frees it', () => {
  const { dir, cleanup } = scratch();
  try {
    const env = { CLAW_SLICE_LEASE_DIR: join(dir, 'l') };
    const first = cli(
      env,
      'acquire',
      'slice-a',
      '--ttl',
      '30m',
      '--services',
      'chat-service,frontend',
    );
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /slice "slice-a"/);
    assert.match(first.stdout, /chat-service, frontend/);
    assert.match(first.stdout, /never starts or stops containers/);

    const again = cli(env, 'acquire', 'slice-a');
    assert.equal(again.status, 3);
    assert.match(again.stderr, /already holds the lease/);

    const other = cli(env, 'acquire', 'slice-b', '--no-wait');
    assert.equal(other.status, 3);
    assert.match(other.stderr, /slice "slice-a" holds/);

    const status = JSON.parse(cli(env, 'status', '--json').stdout);
    assert.equal(status.status, 'active');
    assert.equal(status.lease.slice, 'slice-a');

    assert.equal(cli(env, 'renew', 'slice-a', '--ttl', '1h').status, 0);
    assert.equal(cli(env, 'release', 'slice-b').status, 3);
    assert.equal(cli(env, 'release', 'slice-a').status, 0);
    assert.match(cli(env, 'status').stdout, /free/);
  } finally {
    cleanup();
  }
});

test('CLI: waiting past the cap exits 4 and leaves no waiter file', () => {
  const { dir, cleanup } = scratch();
  try {
    const env = {
      CLAW_SLICE_LEASE_DIR: join(dir, 'l'),
      CLAW_LEASE_WAIT_CAP_MS: '300',
      CLAW_LEASE_POLL_MS: '40',
    };
    assert.equal(cli(env, 'acquire', 'holder').status, 0);
    const late = cli(env, 'acquire', 'late');
    assert.equal(late.status, 4);
    assert.match(late.stderr, /gave up waiting/);
    assert.deepEqual(readdirSync(join(dir, 'l', 'waiters')), []);
  } finally {
    cleanup();
  }
});

test('CLI: a waiting acquire takes over once the holder releases', async () => {
  const { dir, cleanup } = scratch();
  try {
    const env = { CLAW_SLICE_LEASE_DIR: join(dir, 'l'), CLAW_LEASE_POLL_MS: '40' };
    assert.equal(cli(env, 'acquire', 'holder').status, 0);
    const waiter = spawn(process.execPath, [LEASE_CLI, 'acquire', 'next'], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    waiter.stdout.on('data', (chunk) => (out += chunk));
    const closed = new Promise((resolve) => waiter.on('close', resolve));
    const waiters = join(dir, 'l', 'waiters');
    for (
      let i = 0;
      i < 200 && (!existsSync(waiters) || readdirSync(waiters).length === 0);
      i += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(readdirSync(waiters).length, 1, 'the second slice is queued');
    assert.equal(cli(env, 'release', 'holder').status, 0);
    assert.equal(await closed, 0);
    assert.match(out, /slice "next"/);
  } finally {
    cleanup();
  }
});

test('CLI: bad input exits 1 with a reason', () => {
  const { dir, cleanup } = scratch();
  try {
    const env = { CLAW_SLICE_LEASE_DIR: join(dir, 'l') };
    for (const args of [
      ['acquire'],
      ['acquire', 'ok', '--ttl', 'soon'],
      ['acquire', 'ok', '--services', 'Bad Name'],
      ['acquire', 'ok', '--owner-pid', 'abc'],
      ['frobnicate'],
    ]) {
      const result = cli(env, ...args);
      assert.equal(result.status, 1, args.join(' '));
      assert.ok(result.stderr.length > 0);
    }
    assert.equal(existsSync(join(dir, 'l', 'lease.json')), false);
  } finally {
    cleanup();
  }
});

test('main is importable and returns codes instead of exiting', async () => {
  const { dir, cleanup } = scratch();
  try {
    let out = '';
    const code = await leaseMain(['status'], {
      env: { CLAW_SLICE_LEASE_DIR: join(dir, 'l') },
      out: (text) => (out += text),
    });
    assert.equal(code, 0);
    assert.match(out, /free/);
    assert.equal(pidAlive(process.pid), true);
  } finally {
    cleanup();
  }
});

test('the lease file survives CRLF and a BOM written by an editor on Windows', async () => {
  const { dir, cleanup } = scratch();
  try {
    const { lease, clock } = fakeLease(dir);
    const body = {
      slice: 'edited',
      token: 't',
      services: [],
      acquiredAt: clock.now,
      expiresAt: clock.now + 10 * MIN,
      ttlMs: 10 * MIN,
    };
    writeFileSync(
      join(dir, 'lease', 'lease.json'),
      `﻿${JSON.stringify(body, null, 2).replace(/\n/g, '\r\n')}\r\n`,
    );
    assert.equal(lease.status().lease.slice, 'edited');
    assert.equal(readFileSync(join(dir, 'lease', 'lease.json'), 'utf8').includes('\r\n'), true);
  } finally {
    cleanup();
  }
});
