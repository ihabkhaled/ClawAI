// The single-holder lease for the shared dev stack (https://claw.local) live lane.
// One file, created exclusively (`wx`), says which slice owns the lane until when.
//
//   lease.json             {token, slice, pid, services, acquiredAt, renewedAt, expiresAt, ttlMs}
//   waiters/<ts>-<pid>-<rand>.json   one per waiting acquire; name order is FIFO order
//
// The lease is advisory bookkeeping between agents. It never starts or stops a
// container; `services` is what the slice says it points at its worktree, kept
// so a human (or the next slice) can see who is using what.
import { readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  LEASE_POLL_MS,
  LEASE_WAIT_CAP_MS,
  PARTIAL_GRACE_MS,
  defaultSleep,
  ensureDir,
  leaseDir,
  pidAlive,
  randomId,
  readState,
  safeUnlink,
  touch,
} from './queue-fs.mjs';

export const DEFAULT_TTL_MS = 45 * 60 * 1000;
export const MAX_TTL_MS = 8 * 60 * 60 * 1000;
export const WAITER_STALE_MS = 60 * 1000;
export const SLICE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const SERVICE_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** `code` is the CLI exit code: 3 refused, 4 wait cap, 1 bad input. */
export class LeaseError extends Error {
  constructor(message, code, kind) {
    super(message);
    this.name = 'LeaseError';
    this.code = code;
    this.kind = kind;
  }
}

export function parseServices(text) {
  if (text === undefined || text === '') return [];
  const names = String(text)
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  for (const name of names) {
    if (!SERVICE_NAME.test(name)) {
      throw new LeaseError(
        `invalid service name "${name}" (lowercase letters, digits, dashes)`,
        1,
        'input',
      );
    }
  }
  return [...new Set(names)];
}

export function validateSlice(slice) {
  if (!SLICE_NAME.test(slice ?? '')) {
    throw new LeaseError(
      `invalid slice name "${slice ?? ''}" (letters, digits, dot, dash, underscore; max 64)`,
      1,
      'input',
    );
  }
  return slice;
}

export function validateTtl(ttlMs) {
  if (!Number.isFinite(ttlMs) || ttlMs < 1000 || ttlMs > MAX_TTL_MS) {
    throw new LeaseError('ttl must be between 1s and 8h (examples: 30m, 2h)', 1, 'input');
  }
  return ttlMs;
}

export function createLease(options = {}) {
  const env = options.env ?? process.env;
  const dir = options.dir ?? leaseDir(env);
  const now = options.now ?? Date.now;
  const alive = options.pidAlive ?? pidAlive;
  const sleep = options.sleep ?? defaultSleep;
  const file = join(dir, 'lease.json');
  const waitersDir = join(dir, 'waiters');
  ensureDir(waitersDir);

  /**
   * Current lease, classified. `active`: valid. `expired`: past its TTL.
   * `orphaned`: owner pid recorded and dead. `none`: nobody. Expired and
   * orphaned leases are still reported (so status can say why) but may be reclaimed.
   */
  function read() {
    const entry = readState(file, now());
    if (entry.state === 'missing') return { status: 'none' };
    if (entry.state === 'partial') {
      if (entry.ageMs < PARTIAL_GRACE_MS) {
        return { status: 'active', lease: { slice: '(being written)' }, raw: entry.raw };
      }
      return {
        status: 'expired',
        lease: { slice: '(corrupt)' },
        raw: entry.raw,
        reason: 'corrupt',
      };
    }
    const lease = entry.data;
    if (typeof lease.expiresAt !== 'number' || lease.expiresAt <= now()) {
      return { status: 'expired', lease, raw: entry.raw, reason: 'ttl-expired' };
    }
    if (lease.pid && !alive(lease.pid)) {
      return { status: 'orphaned', lease, raw: entry.raw, reason: 'owner-dead' };
    }
    return { status: 'active', lease, raw: entry.raw };
  }

  /** Remove an expired/orphaned lease, but only the exact one we judged dead. */
  function reclaim(current) {
    const again = readState(file, now());
    if (again.state === 'missing' || again.raw !== current.raw) return false;
    return safeUnlink(file);
  }

  function readWaiters() {
    let names = [];
    try {
      names = readdirSync(waitersDir)
        .filter((name) => name.endsWith('.json'))
        .sort();
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    const result = [];
    for (const name of names) {
      const path = join(waitersDir, name);
      const entry = readState(path, now());
      if (entry.state === 'missing') continue;
      const live =
        entry.state === 'partial'
          ? entry.ageMs < PARTIAL_GRACE_MS
          : alive(entry.data.pid) && entry.ageMs <= WAITER_STALE_MS;
      if (!live) {
        const again = readState(path, now());
        if (again.state !== 'missing' && again.raw === entry.raw) safeUnlink(path);
        continue;
      }
      result.push({ name, path, ...(entry.state === 'ok' ? entry.data : {}) });
    }
    return result;
  }

  function writeLease(body) {
    writeFileSync(file, JSON.stringify(body), { flag: 'wx' });
  }

  function overwriteLease(body) {
    const temp = join(dir, `lease.${process.pid}.${randomId()}.tmp`);
    writeFileSync(temp, JSON.stringify(body));
    try {
      renameSync(temp, file);
    } catch (error) {
      safeUnlink(temp);
      if (error?.code !== 'EPERM' && error?.code !== 'EBUSY' && error?.code !== 'EACCES')
        throw error;
      writeFileSync(file, JSON.stringify(body));
    }
  }

  function describeHolder(lease) {
    const left = Math.max(0, (lease.expiresAt ?? 0) - now());
    return `slice "${lease.slice}" holds the dev-stack lease (${Math.ceil(left / 60000)} min left)`;
  }

  /** One attempt: take the lease if it is free (or reclaimable) and it is our turn. Returns the lease or null. */
  function tryTake(request, waiter) {
    const current = read();
    if (current.status === 'expired' || current.status === 'orphaned') reclaim(current);
    else if (current.status === 'active') return null;
    const queue = readWaiters();
    if (waiter) {
      if (queue[0]?.name !== waiter.name) return null;
    } else if (queue.length > 0) {
      return null;
    }
    const at = now();
    const body = {
      token: randomId() + randomId(),
      slice: request.slice,
      pid: request.ownerPid ?? null,
      services: request.services,
      acquiredAt: at,
      renewedAt: at,
      expiresAt: at + request.ttlMs,
      ttlMs: request.ttlMs,
    };
    try {
      writeLease(body);
    } catch (error) {
      if (error?.code === 'EEXIST') return null;
      throw error;
    }
    return body;
  }

  /**
   * Take the lease for `slice`. A slice that already holds it is refused (use
   * renew). With `wait: false` a held lease is refused at once; otherwise the
   * caller joins the FIFO of waiters and polls, giving up at the 60-minute cap.
   */
  async function acquire(request) {
    const slice = validateSlice(request.slice);
    const ttlMs = validateTtl(request.ttlMs ?? DEFAULT_TTL_MS);
    const full = {
      slice,
      ttlMs,
      services: request.services ?? [],
      ownerPid: request.ownerPid ?? null,
    };
    const wait = request.wait !== false;
    const pollMs = request.pollMs ?? LEASE_POLL_MS;
    const waitCapMs = Math.min(request.waitCapMs ?? LEASE_WAIT_CAP_MS, LEASE_WAIT_CAP_MS);

    const current = read();
    if (current.status === 'active' && current.lease.slice === slice) {
      throw new LeaseError(
        `slice "${slice}" already holds the lease; use "renew" to extend it, or "release" first`,
        3,
        'already-held',
      );
    }
    if (!wait) {
      const lease = tryTake(full, null);
      if (lease) return lease;
      const now2 = read();
      const why =
        now2.status === 'active' ? describeHolder(now2.lease) : 'other slices are queued for it';
      throw new LeaseError(`${why}; not waiting (--no-wait)`, 3, 'held');
    }

    const start = now();
    const waiterName = `${String(start).padStart(15, '0')}-${process.pid}-${randomId()}.json`;
    const waiter = { name: waiterName, path: join(waitersDir, waiterName) };
    writeFileSync(waiter.path, JSON.stringify({ pid: process.pid, slice, queuedAt: start }));
    request.onWaiter?.(waiter);
    try {
      for (;;) {
        touch(waiter.path, now());
        const lease = tryTake(full, waiter);
        if (lease) return lease;
        const waited = now() - start;
        if (waited >= waitCapMs) {
          throw new LeaseError(
            `gave up waiting for the dev-stack lease after ${Math.round(waited / 1000)}s`,
            4,
            'wait-cap',
          );
        }
        const holder = read();
        const ahead = readWaiters().findIndex((entry) => entry.name === waiter.name);
        request.onWait?.({
          waitedMs: waited,
          ahead: Math.max(ahead, 0),
          holder: holder.lease ?? null,
        });
        await sleep(Math.min(pollMs, Math.max(waitCapMs - waited, 1)));
      }
    } finally {
      safeUnlink(waiter.path);
    }
  }

  /** Give the lease back. Idempotent when nobody holds it; refuses another slice's lease unless `force`. */
  function release(slice, { force = false } = {}) {
    validateSlice(slice);
    const current = read();
    if (current.status === 'none') return { released: false, reason: 'not-held' };
    const holder = current.lease.slice;
    if (holder !== slice && !force) {
      if (current.status === 'active') {
        throw new LeaseError(
          `${describeHolder(current.lease)}, not "${slice}"; use --force to take it over`,
          3,
          'not-yours',
        );
      }
      // expired or orphaned leases belong to nobody: clearing them is safe
    }
    reclaim(current);
    return { released: true, holder, forced: holder !== slice, status: current.status };
  }

  /** Extend the TTL of the lease this slice holds (from now, keeping the original ttl unless given). */
  function renew(slice, ttlMs) {
    validateSlice(slice);
    const current = read();
    if (current.status === 'none' || current.lease.slice !== slice) {
      throw new LeaseError(
        current.status === 'none'
          ? `slice "${slice}" does not hold the lease (nobody does)`
          : `slice "${slice}" does not hold the lease; ${describeHolder(current.lease)}`,
        3,
        'not-yours',
      );
    }
    if (current.status === 'orphaned') {
      throw new LeaseError('the lease owner process is gone; acquire it again', 3, 'orphaned');
    }
    const ttl = validateTtl(ttlMs ?? current.lease.ttlMs ?? DEFAULT_TTL_MS);
    const at = now();
    const body = { ...current.lease, renewedAt: at, expiresAt: at + ttl, ttlMs: ttl };
    overwriteLease(body);
    return body;
  }

  function status() {
    const current = read();
    return {
      dir,
      status: current.status,
      reason: current.reason ?? null,
      lease: current.lease ?? null,
      waiting: readWaiters().map(({ pid, slice, queuedAt }) => ({ pid, slice, queuedAt })),
    };
  }

  return { dir, read, status, acquire, release, renew, readWaiters };
}
