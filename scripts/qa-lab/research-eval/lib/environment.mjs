// What was running while we measured: git state, and (local stack only) the paid
// search meter and the container restarts. Everything here is read-only.
import { execFileSync } from 'node:child_process';

const LOCAL_HOSTS = new Set(['claw.local', 'localhost', '127.0.0.1']);
const SAFE_ID = /^[a-z0-9]{10,40}$/i;

export function assertLocalBase(base) {
  const host = new URL(base).hostname;
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `refusing ${host}: this tool creates users and runs load, so it only targets the local stack`,
    );
  }
}

function tryRun(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20_000,
      maxBuffer: 32 * 1024 * 1024,
    }).trim();
  } catch {
    return null;
  }
}

export function gitState(repoRoot, watched = []) {
  const head = tryRun('git', ['-C', repoRoot, 'rev-parse', 'HEAD']) ?? 'unknown';
  const dirty = {};
  for (const dir of watched) {
    const status = tryRun('git', ['-C', repoRoot, 'status', '--porcelain', '--', dir]);
    dirty[dir] = status === null ? null : status.split('\n').filter(Boolean).length;
  }
  return { head, dirty };
}

function containerEnv(container, name) {
  return tryRun('docker', ['exec', container, 'printenv', name]);
}

/**
 * Paid searches the throw-away user really consumed, from the local usage ledger:
 * one CONSUMED WEB_SEARCH unit per network call, its request id naming the
 * provider. Null when it cannot be read (the caller then charges an upper bound).
 */
export function paidSearchUnits({ userId, providerId, authContainer = 'claw-pg-auth' }) {
  if (!SAFE_ID.test(userId ?? '') || !SAFE_ID.test(providerId ?? '')) return null;
  const user = containerEnv(authContainer, 'POSTGRES_USER');
  const database = containerEnv(authContainer, 'POSTGRES_DB');
  if (user === null || database === null) return null;
  // Both ids are validated against SAFE_ID above, so they cannot carry SQL.
  const sql = `select count(*) from feature_usage_records where user_id='${userId}' and feature='WEB_SEARCH' and state='CONSUMED' and request_id like '%:${providerId}:%'`;
  const out = tryRun('docker', [
    'exec',
    authContainer,
    'psql',
    '-U',
    user,
    '-d',
    database,
    '-tAc',
    sql,
  ]);
  const count = Number(out);
  return out === null || out === '' || !Number.isInteger(count) ? null : count;
}

/** How often a service restarted (hot reload included) since `sinceIso`. */
export function serviceStarts(container, sinceIso) {
  const out = tryRun('docker', ['logs', '--since', sinceIso, container]);
  if (out === null) return null;
  return out.split('Nest application successfully started').length - 1;
}

/** `{ memMiB, cpuPct }` per container from one `docker stats` sample. */
export function parseDockerStats(output) {
  const out = {};
  for (const line of String(output ?? '').split('\n')) {
    const [name, mem, cpu] = line.split('|');
    if (!name || !mem) continue;
    const used = /^\s*([\d.]+)\s*(KiB|MiB|GiB|B)/u.exec(mem);
    if (!used) continue;
    const factor = { B: 1 / 1048576, KiB: 1 / 1024, MiB: 1, GiB: 1024 }[used[2]];
    out[name.trim()] = {
      memMiB: Math.round(Number(used[1]) * factor * 10) / 10,
      cpuPct: Number.parseFloat(cpu ?? '') || 0,
    };
  }
  return out;
}
