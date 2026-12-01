// Spend ledger with a hard cap, shared by every eval run of the track.
// The cap is in code: no flag can raise it. Reserve the worst case BEFORE work,
// settle what was really spent after. One process at a time (lock file).
import fs from 'node:fs';
import path from 'node:path';

export const HARD_CAP_USD = 6;
/**
 * List price per paid Google search (SerpApi Developer plan, 75 USD for 5,000).
 * A flag may raise it, never lower it below zero.
 */
export const SERPAPI_USD_PER_SEARCH = 0.015;
/** Most paid searches one chat case can cause: depth-5 round plus four follow-ups. */
export const SERPAPI_WORST_CASE_SEARCHES = 14;
/** chat clamps depth to 3: 3 Google queries + 1 extra page in round 1 (research-service budgets). */
const SERPAPI_ROUND_ONE_UPPER = 4;

export class SpendCapError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SpendCapError';
  }
}

export function effectiveCap(requested) {
  if (requested === null || requested === undefined) return HARD_CAP_USD;
  if (!Number.isFinite(requested) || requested < 0)
    throw new Error('--max-usd must be a number >= 0');
  return Math.min(requested, HARD_CAP_USD);
}

/** Upper bound of paid searches for a researched case when no meter can be read. */
export function estimatedPaidSearches({ researchRan, depth }) {
  if (!researchRan) return 0;
  const rounds = Math.max(1, Number(depth) || 1);
  return Math.min(SERPAPI_WORST_CASE_SEARCHES, SERPAPI_ROUND_ONE_UPPER + (rounds - 1));
}

export function worstCaseCaseUsd(serpUsd = SERPAPI_USD_PER_SEARCH) {
  return SERPAPI_WORST_CASE_SEARCHES * serpUsd;
}

export class SpendLedger {
  constructor(file, { capUsd = HARD_CAP_USD } = {}) {
    this.file = file;
    this.capUsd = effectiveCap(capUsd);
    this.reserved = new Map();
    this.entries = this.read();
  }

  read() {
    if (!fs.existsSync(this.file)) return [];
    // A broken ledger must stop the run, never reset the spend to zero.
    const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (!Array.isArray(parsed?.entries)) throw new Error(`spend ledger unreadable: ${this.file}`);
    return parsed.entries;
  }

  spent() {
    return this.entries.reduce((sum, e) => sum + e.usd, 0);
  }

  pending() {
    return [...this.reserved.values()].reduce((sum, usd) => sum + usd, 0);
  }

  remaining() {
    return this.capUsd - this.spent() - this.pending();
  }

  /** Holds the worst case of one unit of work; throws before anything is spent. */
  reserve(key, usd) {
    if (!Number.isFinite(usd) || usd < 0) throw new Error('reservation must be a number >= 0');
    if (this.spent() + this.pending() + usd > this.capUsd + 1e-9) {
      throw new SpendCapError(
        `spend cap ${this.capUsd.toFixed(2)} USD: spent ${this.spent().toFixed(4)}, held ${this.pending().toFixed(4)}, next ${usd.toFixed(4)}`,
      );
    }
    this.reserved.set(key, usd);
  }

  /** Releases the hold and records the real (or upper-bound) spend, persisted at once. */
  settle(key, usd, detail = {}) {
    const held = this.reserved.get(key) ?? 0;
    this.reserved.delete(key);
    // An unknown cost is charged as the worst case that was held, never as zero.
    const charged = Number.isFinite(usd) && usd >= 0 ? usd : held;
    this.entries.push({ key, usd: charged, at: new Date().toISOString(), ...detail });
    this.write();
    return charged;
  }

  release(key) {
    this.reserved.delete(key);
  }

  write() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    fs.writeFileSync(
      temp,
      JSON.stringify(
        { capUsd: this.capUsd, spentUsd: this.spent(), entries: this.entries },
        null,
        1,
      ),
    );
    fs.renameSync(temp, this.file);
  }
}

/** Exclusive lock so two runs cannot each believe the whole cap is free. */
export function acquireLock(file) {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  if (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    if (processAlive(pid)) throw new Error(`another run holds the spend ledger (pid ${pid})`);
    fs.rmSync(lock, { force: true });
  }
  fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  return () => fs.rmSync(lock, { force: true });
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}
