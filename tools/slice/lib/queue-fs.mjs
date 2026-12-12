// Low-level helpers shared by the slice queue and the slice lease: state
// directories under the OS temp dir, process liveness, duration parsing and
// tolerant JSON reads. Node standard library only; identical on Windows and
// Linux. Everything that touches time or process liveness takes the clock /
// liveness function as a parameter so tests never wait for real timeouts.
import { mkdirSync, readFileSync, statSync, unlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_SLOTS = 4;
export const MIN_SLOTS = 1;
export const MAX_SLOTS = 8;
export const QUEUE_POLL_MS = 2000;
export const QUEUE_WAIT_CAP_MS = 45 * 60 * 1000;
export const LEASE_POLL_MS = 5000;
export const LEASE_WAIT_CAP_MS = 60 * 60 * 1000;
export const EXIT_REFUSED = 3;
export const EXIT_WAIT_CAP = 4;

/** A file being written (open, not yet filled) is trusted this long before it counts as corrupt. */
export const PARTIAL_GRACE_MS = 5000;

export function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** True when a process with this pid exists (EPERM means it exists but is not ours). */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export function queueDir(env = process.env) {
  return env.CLAW_SLICE_QUEUE_DIR || join(tmpdir(), 'claw-slice-queue');
}

export function leaseDir(env = process.env) {
  return env.CLAW_SLICE_LEASE_DIR || join(tmpdir(), 'claw-slice-lease');
}

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

/** Unlink and swallow "already gone" so two cleaners never fail each other. */
export function safeUnlink(path) {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    // EPERM/EBUSY on Windows while another process has the file open: leave it, it is retried.
    if (error?.code === 'EPERM' || error?.code === 'EBUSY') return false;
    throw error;
  }
}

/** Set a file's mtime from the injected clock (the heartbeat). Missing file is ignored. */
export function touch(path, nowMs) {
  const when = new Date(nowMs);
  try {
    utimesSync(path, when, when);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Read a JSON state file without trusting it.
 * `missing`: no file. `ok`: parsed, with `raw` text and `mtimeMs`.
 * `partial`: unparseable (a writer is mid-write, or the file is corrupt); the caller
 * decides with `ageMs` against PARTIAL_GRACE_MS.
 */
export function readState(path, nowMs) {
  let raw;
  let mtimeMs;
  try {
    raw = readFileSync(path, 'utf8');
    mtimeMs = statSync(path).mtimeMs;
  } catch (error) {
    if (error?.code === 'ENOENT') return { state: 'missing' };
    if (error?.code === 'EPERM' || error?.code === 'EBUSY' || error?.code === 'EACCES') {
      return { state: 'partial', raw: '', mtimeMs: nowMs, ageMs: 0 };
    }
    throw error;
  }
  const ageMs = Math.max(0, nowMs - mtimeMs);
  try {
    const data = JSON.parse(raw.replace(/^﻿/, ''));
    if (data === null || typeof data !== 'object') throw new Error('not an object');
    return { state: 'ok', data, raw, mtimeMs, ageMs };
  } catch {
    return { state: 'partial', raw, mtimeMs, ageMs };
  }
}

/** "90s", "45m", "2h", or a bare number of minutes. Returns milliseconds or null. */
export function parseDuration(text) {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/i.exec(String(text ?? '').trim());
  if (!match) return null;
  const value = Number(match[1]);
  const unit = (match[2] ?? 'm').toLowerCase();
  const factor = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit];
  const ms = Math.round(value * factor);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** 3m12s style, for status output. */
export function formatDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** CLAW_SLICE_SLOTS: an integer 1..8. Anything else falls back to 4 and says why. */
export function resolveSlots(env = process.env) {
  const raw = env.CLAW_SLICE_SLOTS;
  if (raw === undefined || raw === '') return { slots: DEFAULT_SLOTS, warning: null };
  const value = Number(raw);
  if (Number.isInteger(value) && value >= MIN_SLOTS && value <= MAX_SLOTS) {
    return { slots: value, warning: null };
  }
  return {
    slots: DEFAULT_SLOTS,
    warning: `CLAW_SLICE_SLOTS=${raw} is not an integer ${MIN_SLOTS}..${MAX_SLOTS}; using ${DEFAULT_SLOTS}.`,
  };
}

/** Test knob: an env override may only shorten a wait cap or poll, never lengthen the cap. */
export function envMs(env, name, fallback, { max = Infinity, min = 1 } = {}) {
  const value = Number(env[name]);
  if (!Number.isFinite(value) || value < min) return fallback;
  return Math.min(value, max);
}

export function randomId() {
  return Math.random().toString(36).slice(2, 8);
}

/** Pull the value of `--flag value` / `--flag=value` out of args; returns [value|undefined, rest]. */
export function takeOption(args, flag) {
  const rest = [];
  let value;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag) {
      value = args[i + 1];
      i += 1;
    } else if (arg.startsWith(`${flag}=`)) {
      value = arg.slice(flag.length + 1);
    } else {
      rest.push(arg);
    }
  }
  return [value, rest];
}

/** Remove a boolean `--flag`; returns [present, rest]. */
export function takeFlag(args, flag) {
  const rest = args.filter((arg) => arg !== flag);
  return [rest.length !== args.length, rest];
}
