// The machine-wide FIFO slot queue. State is plain files under one directory:
//
//   slot-<n>.json          one per running job: {token, pid, childPid, startedAt, label, cwd}
//   tickets/<ts>-<pid>-<rand>.json   one per waiting job; name order is FIFO order
//
// A slot is taken with an exclusive create (`wx`), so the number of slot files
// can never exceed the limit even when many processes race. Waiters take a
// ticket first and may only claim a slot when their rank is below the number of
// free slots, which is what keeps the order first-come, first-served.
//
// Holders and waiters keep their file's mtime fresh (heartbeat). A file is stale
// when its process is gone (and, for a slot, its child too) or its heartbeat is
// older than the limit; stale files are reclaimed by whoever notices.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  PARTIAL_GRACE_MS,
  QUEUE_POLL_MS,
  QUEUE_WAIT_CAP_MS,
  defaultSleep,
  ensureDir,
  pidAlive,
  queueDir,
  randomId,
  readState,
  resolveSlots,
  safeUnlink,
  touch,
} from './queue-fs.mjs';

/** A slot whose holder has not heartbeat for this long is reclaimed even if its pid answers (pid reuse). */
export const SLOT_STALE_MS = 5 * 60 * 1000;
/** A waiting ticket whose owner has not heartbeat for this long is dropped. */
export const TICKET_STALE_MS = 30 * 1000;
export const SLOT_FILE = /^slot-(\d+)\.json$/;

export class QueueWaitCapError extends Error {
  constructor(waitedMs) {
    super(`gave up waiting for a free slot after ${Math.round(waitedMs / 1000)}s`);
    this.name = 'QueueWaitCapError';
    this.waitedMs = waitedMs;
  }
}

function listDir(path) {
  try {
    return readdirSync(path);
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

export function createQueue(options = {}) {
  const env = options.env ?? process.env;
  const dir = options.dir ?? queueDir(env);
  const slots = options.slots ?? resolveSlots(env).slots;
  const now = options.now ?? Date.now;
  const alive = options.pidAlive ?? pidAlive;
  const sleep = options.sleep ?? defaultSleep;
  const ticketsDir = join(dir, 'tickets');
  ensureDir(ticketsDir);

  function slotVerdict(entry) {
    if (entry.state === 'partial') {
      return entry.ageMs < PARTIAL_GRACE_MS ? { live: true } : { live: false, reason: 'corrupt' };
    }
    const { pid, childPid } = entry.data;
    if (entry.ageMs > SLOT_STALE_MS) return { live: false, reason: 'heartbeat-stale' };
    if (alive(pid) || (childPid && alive(childPid))) return { live: true };
    return { live: false, reason: 'dead-pid' };
  }

  function ticketVerdict(entry) {
    if (entry.state === 'partial') {
      return entry.ageMs < PARTIAL_GRACE_MS ? { live: true } : { live: false, reason: 'corrupt' };
    }
    if (!alive(entry.data.pid)) return { live: false, reason: 'dead-pid' };
    if (entry.ageMs > TICKET_STALE_MS) return { live: false, reason: 'heartbeat-stale' };
    return { live: true };
  }

  /** Delete a stale file only if it still holds the bytes we judged stale (a new owner may have raced in). */
  function reclaim(path, entry) {
    const again = readState(path, now());
    if (again.state === 'missing') return false;
    if (again.raw !== entry.raw) return false;
    return safeUnlink(path);
  }

  /** Live slot holders, after reclaiming every dead one. */
  function readSlots() {
    const result = [];
    for (const name of listDir(dir).filter((file) => SLOT_FILE.test(file))) {
      const path = join(dir, name);
      const entry = readState(path, now());
      if (entry.state === 'missing') continue;
      const verdict = slotVerdict(entry);
      if (!verdict.live) {
        reclaim(path, entry);
        continue;
      }
      result.push({
        slot: Number(SLOT_FILE.exec(name)[1]),
        path,
        ...(entry.state === 'ok' ? entry.data : { pid: null, partial: true }),
        ageMs: entry.ageMs,
      });
    }
    return result.sort((a, b) => a.slot - b.slot);
  }

  /** Live waiting tickets in FIFO order, after dropping stale ones. */
  function readTickets() {
    const result = [];
    for (const name of listDir(ticketsDir)
      .filter((file) => file.endsWith('.json'))
      .sort()) {
      const path = join(ticketsDir, name);
      const entry = readState(path, now());
      if (entry.state === 'missing') continue;
      const verdict = ticketVerdict(entry);
      if (!verdict.live) {
        reclaim(path, entry);
        continue;
      }
      result.push({ name, path, ...(entry.state === 'ok' ? entry.data : {}), ageMs: entry.ageMs });
    }
    return result;
  }

  function snapshot() {
    return { dir, slots, holders: readSlots(), waiting: readTickets() };
  }

  function takeTicket(info) {
    const name = `${String(now()).padStart(15, '0')}-${process.pid}-${randomId()}.json`;
    const path = join(ticketsDir, name);
    const body = {
      pid: process.pid,
      label: info.label ?? '',
      cwd: info.cwd ?? '',
      queuedAt: now(),
    };
    writeFileSync(path, JSON.stringify(body));
    return { name, path };
  }

  /** One attempt to turn a ticket into a slot. Returns a handle, or null when it is not our turn yet. */
  function tryClaim(ticket, info) {
    const holders = readSlots();
    const free = slots - holders.length;
    if (free <= 0) return null;
    const rank = readTickets().findIndex((entry) => entry.name === ticket.name);
    if (rank === -1) return 'ticket-lost';
    if (rank >= free) return null;
    const token = randomId() + randomId();
    const body = {
      token,
      pid: process.pid,
      childPid: null,
      startedAt: now(),
      label: info.label ?? '',
      cwd: info.cwd ?? '',
    };
    for (let slot = 1; slot <= slots; slot += 1) {
      const path = join(dir, `slot-${slot}.json`);
      try {
        writeFileSync(path, JSON.stringify(body), { flag: 'wx' });
      } catch (error) {
        if (error?.code === 'EEXIST') continue;
        throw error;
      }
      safeUnlink(ticket.path);
      return makeHandle(slot, path, body);
    }
    return null;
  }

  function makeHandle(slot, path, body) {
    let released = false;
    return {
      slot,
      path,
      body,
      /** Keep the slot fresh; call on an interval. */
      heartbeat() {
        if (!released) touch(path, now());
      },
      /** Record the running child so a dead wrapper with a live child still counts as busy. */
      setChild(childPid) {
        body.childPid = childPid;
        if (!released) writeFileSync(path, JSON.stringify(body));
      },
      /** Idempotent. Only deletes the file if it is still ours. */
      release() {
        if (released) return;
        released = true;
        const entry = readState(path, now());
        if (entry.state === 'ok' && entry.data.token !== body.token) return;
        safeUnlink(path);
      },
    };
  }

  /**
   * Block until a slot is ours. Rejects with QueueWaitCapError after `waitCapMs`
   * (never waits forever). `onWait(position, waitedMs)` is called every poll.
   * The ticket is registered through `onTicket` so a signal handler can drop it.
   */
  async function acquire(info = {}, acquireOptions = {}) {
    const waitCapMs = Math.min(acquireOptions.waitCapMs ?? QUEUE_WAIT_CAP_MS, QUEUE_WAIT_CAP_MS);
    const pollMs = acquireOptions.pollMs ?? QUEUE_POLL_MS;
    const start = now();
    let ticket = takeTicket(info);
    acquireOptions.onTicket?.(ticket);
    for (;;) {
      touch(ticket.path, now());
      const claimed = tryClaim(ticket, info);
      if (claimed === 'ticket-lost') {
        // Reaped while this process was stalled (laptop sleep): re-queue at the back.
        ticket = takeTicket(info);
        acquireOptions.onTicket?.(ticket);
      } else if (claimed) {
        return claimed;
      }
      const waited = now() - start;
      if (waited >= waitCapMs) {
        safeUnlink(ticket.path);
        throw new QueueWaitCapError(waited);
      }
      const position = readTickets().findIndex((entry) => entry.name === ticket.name) + 1;
      acquireOptions.onWait?.(Math.max(position, 1), waited);
      await sleep(Math.min(pollMs, Math.max(waitCapMs - waited, 1)));
    }
  }

  function dropTicket(ticket) {
    safeUnlink(ticket.path);
  }

  return {
    dir,
    slots,
    snapshot,
    readSlots,
    readTickets,
    acquire,
    takeTicket,
    tryClaim,
    dropTicket,
  };
}
