// The local slice ledger: schema, state machine, atomic writes and a lock with
// stale detection. The file lives in `.ai/local/slices.json` (git-ignored, per
// machine) and is the only record of which slices exist; `slice:status`
// reconciles it against git and GitHub.
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

export const LEDGER_REL = '.ai/local/slices.json';
export const LEDGER_VERSION = 1;

export const SLICE_STATES = [
  'STARTED',
  'CHECKED',
  'LANDED_BRANCH',
  'PR_OPEN',
  'MERGED',
  'PARKED',
  'ABANDONED',
];

/** A slice in one of these is finished: nothing to reconcile and nothing blocks a batch. */
export const TERMINAL_STATES = ['MERGED', 'ABANDONED'];

/** Allowed state changes. Setting a slice to the state it is already in only updates metadata. */
export const TRANSITIONS = {
  STARTED: ['CHECKED', 'PARKED', 'ABANDONED'],
  CHECKED: ['STARTED', 'LANDED_BRANCH', 'PARKED', 'ABANDONED'],
  LANDED_BRANCH: ['STARTED', 'PR_OPEN', 'PARKED', 'ABANDONED'],
  PR_OPEN: ['LANDED_BRANCH', 'STARTED', 'MERGED', 'PARKED', 'ABANDONED'],
  PARKED: ['STARTED', 'CHECKED', 'LANDED_BRANCH', 'PR_OPEN', 'ABANDONED'],
  MERGED: [],
  ABANDONED: [],
};

export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_NAME_LENGTH = 48;
const MAX_TEXT_LENGTH = 2000;
const ENTRY_KEYS = [
  'name',
  'branch',
  'worktreePath',
  'owner',
  'state',
  'createdAt',
  'updatedAt',
  'prNumber',
  'headSha',
  'handoffNote',
  'parkedReason',
  'dependsOn',
];

const BOM_PATTERN = new RegExp(`^${String.fromCharCode(0xfeff)}`);

export class LedgerError extends Error {}

export function branchFor(name) {
  return `slice/${name}`;
}

export function validateName(name) {
  if (typeof name !== 'string' || name.length === 0) return 'slice name is required';
  if (name.length > MAX_NAME_LENGTH)
    return `slice name is longer than ${MAX_NAME_LENGTH} characters`;
  if (!NAME_PATTERN.test(name)) return `slice name "${name}" must be kebab-case (a-z, 0-9, "-")`;
  return null;
}

export function canTransition(from, to) {
  return from === to ? !TERMINAL_STATES.includes(from) : (TRANSITIONS[from] ?? []).includes(to);
}

function isIso(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/** Problems with one ledger entry; empty when valid. */
export function validateEntry(entry, key = entry?.name) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    return [`entry "${key}" is not an object`];
  }
  const problems = [];
  const bad = (message) => problems.push(`entry "${key}": ${message}`);
  const nameProblem = validateName(entry.name);
  if (nameProblem) bad(nameProblem);
  if (entry.name !== key) bad(`name "${entry.name}" does not match its key`);
  if (entry.branch !== branchFor(entry.name)) bad(`branch must be "${branchFor(entry.name)}"`);
  if (typeof entry.worktreePath !== 'string' || entry.worktreePath === '') {
    bad('worktreePath must be a non-empty string');
  }
  if (typeof entry.owner !== 'string' || entry.owner === '' || entry.owner.length > 80) {
    bad('owner must be a non-empty string of at most 80 characters');
  }
  if (!SLICE_STATES.includes(entry.state)) bad(`state "${entry.state}" is not one of the states`);
  if (!isIso(entry.createdAt)) bad('createdAt must be an ISO date');
  if (!isIso(entry.updatedAt)) bad('updatedAt must be an ISO date');
  if (entry.prNumber !== null && !(Number.isInteger(entry.prNumber) && entry.prNumber > 0)) {
    bad('prNumber must be null or a positive integer');
  }
  if (entry.headSha !== null && !/^[0-9a-f]{7,64}$/.test(String(entry.headSha))) {
    bad('headSha must be null or a hex commit id');
  }
  for (const field of ['handoffNote', 'parkedReason']) {
    const value = entry[field];
    if (value !== null && (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH)) {
      bad(`${field} must be null or text of at most ${MAX_TEXT_LENGTH} characters`);
    }
  }
  if (entry.state === 'PARKED' && !entry.parkedReason) bad('a PARKED slice needs a parkedReason');
  if (entry.state === 'PR_OPEN' && entry.prNumber === null) bad('a PR_OPEN slice needs a prNumber');
  if (!Array.isArray(entry.dependsOn)) {
    bad('dependsOn must be an array');
  } else {
    for (const dep of entry.dependsOn) {
      if (validateName(dep)) bad(`dependsOn "${dep}" is not a valid slice name`);
      if (dep === entry.name) bad('a slice cannot depend on itself');
    }
  }
  for (const extra of Object.keys(entry)) {
    if (!ENTRY_KEYS.includes(extra)) bad(`unknown field "${extra}"`);
  }
  return problems;
}

/** Problems with a whole ledger document; empty when valid. */
export function validateLedger(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return ['the ledger is not a JSON object'];
  }
  if (data.version !== LEDGER_VERSION) return [`unsupported ledger version ${data.version}`];
  if (data.slices === null || typeof data.slices !== 'object' || Array.isArray(data.slices)) {
    return ['"slices" must be an object keyed by slice name'];
  }
  return Object.entries(data.slices).flatMap(([key, entry]) => validateEntry(entry, key));
}

export function emptyLedger() {
  return { version: LEDGER_VERSION, slices: {} };
}

export function ledgerPathFor(repoRoot) {
  return join(repoRoot, ...LEDGER_REL.split('/'));
}

/**
 * Read the ledger. A missing file is an empty ledger; an unreadable or invalid
 * file THROWS, because writing over a damaged ledger would destroy the only
 * record of the slices it described.
 */
export function readLedger(path) {
  if (!existsSync(path)) return emptyLedger();
  let data;
  try {
    data = JSON.parse(readFileSync(path, 'utf8').replace(BOM_PATTERN, ''));
  } catch (error) {
    throw new LedgerError(`ledger ${path} is not valid JSON (${error.message}); fix or move it`);
  }
  const problems = validateLedger(data);
  if (problems.length > 0)
    throw new LedgerError(`ledger ${path} is invalid: ${problems.join('; ')}`);
  return data;
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Write the ledger through a temporary file and a rename, so a reader never sees half a file. */
export function writeLedgerAtomic(path, ledger) {
  const problems = validateLedger(ledger);
  if (problems.length > 0)
    throw new LedgerError(`refusing to write an invalid ledger: ${problems.join('; ')}`);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const fd = openSync(temp, 'wx');
  try {
    writeSync(fd, `${JSON.stringify(ledger, null, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    renameWithRetry(temp, path);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // The temp file may already be gone; the original ledger is untouched either way.
    }
    throw error;
  }
}

function renameWithRetry(from, to) {
  const transient = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      // Windows reports a briefly-open target (a reader, an antivirus scan) as EPERM/EBUSY.
      if (attempt >= 5 || !transient.has(error.code)) throw error;
      sleepMs(20 * (attempt + 1));
    }
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

function readLock(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, 'utf8'));
  } catch {
    return null;
  }
}

/** A lock is stale when its owner process is gone, or it is older than `staleMs`. */
export function lockIsStale(info, { now = Date.now, staleMs = 120_000 } = {}) {
  if (!info || typeof info.createdAt !== 'number') return true; // a half-written lock file
  if (now() - info.createdAt > staleMs) return true;
  return info.host === hostname() && !pidAlive(info.pid);
}

function acquireLock(lockPath, { now = Date.now, staleMs = 120_000, timeoutMs = 10_000 } = {}) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx');
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), createdAt: now() }));
      } finally {
        closeSync(fd);
      }
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const info = readLock(lockPath);
    if (lockIsStale(info, { now, staleMs })) {
      try {
        // Rename, not unlink: only one contender can move the stale file away.
        renameSync(lockPath, `${lockPath}.stale.${process.pid}`);
        unlinkSync(`${lockPath}.stale.${process.pid}`);
      } catch {
        // Another process recovered it first; loop and try to take the lock.
      }
      continue;
    }
    if (Date.now() > deadline) {
      throw new LedgerError(
        `the slice ledger is locked by pid ${info?.pid} (${lockPath}); retry, or delete the lock if that process is gone`,
      );
    }
    sleepMs(25);
  }
}

/** Run `fn` while holding the ledger lock; the lock is always released. */
export function withLedgerLock(ledgerPath, fn, options = {}) {
  const lockPath = `${ledgerPath}.lock`;
  acquireLock(lockPath, options);
  try {
    return fn();
  } finally {
    try {
      unlinkSync(lockPath);
    } catch {
      // Already recovered as stale by someone else; nothing left to release.
    }
  }
}

/** Lock, read, let `mutate(ledger)` change it, validate and write it back atomically. */
export function updateLedger(ledgerPath, mutate, options = {}) {
  return withLedgerLock(
    ledgerPath,
    () => {
      const ledger = readLedger(ledgerPath);
      const result = mutate(ledger);
      writeLedgerAtomic(ledgerPath, ledger);
      return result;
    },
    options,
  );
}

/**
 * Apply a change to one entry and return the new entry. Throws LedgerError for
 * an illegal transition or a change that would make the entry invalid.
 * patch: { state, prNumber, note, reason, headSha }
 */
export function applyPatch(entry, patch, nowIso, ledger = emptyLedger()) {
  const next = { ...entry, dependsOn: [...entry.dependsOn] };
  const target = patch.state ?? entry.state;
  if (patch.state !== undefined) {
    if (!SLICE_STATES.includes(patch.state)) {
      throw new LedgerError(
        `unknown state "${patch.state}"; use one of ${SLICE_STATES.join(', ')}`,
      );
    }
    if (!canTransition(entry.state, patch.state)) {
      const allowed = TRANSITIONS[entry.state].join(', ') || 'none (terminal)';
      throw new LedgerError(
        `illegal transition ${entry.state} -> ${patch.state} for "${entry.name}"; allowed: ${allowed}`,
      );
    }
  } else if (TERMINAL_STATES.includes(entry.state)) {
    throw new LedgerError(`"${entry.name}" is ${entry.state}; a finished slice cannot be changed`);
  }
  if (target === 'MERGED') {
    const open = entry.dependsOn.filter((dep) => ledger.slices[dep]?.state !== 'MERGED');
    if (open.length > 0) {
      throw new LedgerError(
        `"${entry.name}" depends on ${open.join(', ')}, which is not MERGED yet`,
      );
    }
  }
  next.state = target;
  if (patch.prNumber !== undefined) next.prNumber = patch.prNumber;
  if (patch.note !== undefined) next.handoffNote = patch.note;
  if (patch.headSha !== undefined) next.headSha = patch.headSha;
  if (target === 'PARKED') {
    next.parkedReason = patch.reason ?? patch.note ?? entry.parkedReason;
  } else {
    next.parkedReason = null;
  }
  next.updatedAt = nowIso;
  const problems = validateEntry(next);
  if (problems.length > 0) throw new LedgerError(problems.join('; '));
  return next;
}
