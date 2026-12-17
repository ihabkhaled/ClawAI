#!/usr/bin/env node
// The load check: queue many jobs at once, then prove (1) only the admin-set number run at a time, (2) the worker stays
// inside its CPU and memory limits, (3) the rest of the product stays responsive while they run.
//   node load-check.mjs [--jobs=20] [--worker=claw-research-worker] [--timeout-min=60] [--drain]
// Jobs are started by the seeded Unlimited user (no cap, no charge) after raising the per-user and queue limits; the
// admin settings are put back afterwards. `--drain` waits for every job to end (and reports how long each took);
// without it the check stops after the first job ends and cancels the rest. Heavy: one at a time, never beside another
// heavy job (use `npm run slice:queue -- node ...`). Needs the whole feature, so before it lands this prints NOT_RUN.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './lib/api.mjs';
import {
  adminSettings,
  asAdmin,
  cancelJob,
  control,
  deleteJob,
  eligibility,
  jobIdOf,
  listJobs,
  resetWorld,
  session,
  startJob,
  TERMINAL,
} from './lib/lane.mjs';
import { env, sleep } from './lib/util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) =>
  (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${fallback}`).split('=')[1];
const JOBS = Number(arg('jobs', 20));
const WORKER = arg('worker', env('DR_E2E_WORKER', 'claw-research-worker'));
const TIMEOUT_MS = Number(arg('timeout-min', 60)) * 60_000;
const DRAIN = process.argv.includes('--drain');

const pct = (values, p) =>
  values.length === 0
    ? null
    : [...values].sort((a, b) => a - b)[
        Math.min(values.length - 1, Math.floor((p / 100) * values.length))
      ];
const toBytes = (text) => {
  const m = /^([\d.]+)\s*([KMG]i?)B$/iu.exec(text.trim());
  if (m === null) return 0;
  return Number(m[1]) * { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[m[2][0].toUpperCase()];
};

function dockerLimits(name) {
  try {
    const data = JSON.parse(
      execFileSync('docker', ['inspect', name, '--format', '{{json .HostConfig}}'], {
        encoding: 'utf8',
      }),
    );
    return { cpus: data.NanoCpus / 1e9 || null, memoryBytes: data.Memory || null };
  } catch {
    return null;
  }
}
function dockerSample(name) {
  try {
    const line = execFileSync('docker', ['stats', '--no-stream', '--format', '{{json .}}', name], {
      encoding: 'utf8',
      timeout: 20_000,
    }).trim();
    const row = JSON.parse(line);
    return {
      cpu: Number(row.CPUPerc.replace('%', '')),
      memBytes: toBytes(row.MemUsage.split('/')[0]),
    };
  } catch {
    return null;
  }
}

let probeFailures = 0;
async function latencyOf(path, token) {
  const started = performance.now();
  const res = await call('GET', path, { token, timeout: 15_000 });
  if (res.status >= 400) probeFailures += 1;
  return { ms: performance.now() - started, ok: res.status < 400 };
}

async function main() {
  const limits = dockerLimits(WORKER);
  const admin = await asAdmin();
  const settings = (await call('GET', '/research/deep/admin', { token: admin })).json?.settings;
  const user = await session('unlimited');
  const elig = await eligibility(user);
  const blockers = [];
  if (limits === null)
    blockers.push(`container ${WORKER} does not exist (dr-worker is not on this stack)`);
  if (elig.json?.allowance === undefined)
    blockers.push(
      'no allowance in eligibility (dr-allowance and dr-admission are not on this stack)',
    );
  if ((await control('/health').catch(() => null))?.ok !== true)
    blockers.push('the fixture world is not running');
  if (blockers.length > 0) {
    console.log(`NOT_RUN: ${blockers.join('; ')}`);
    return 0;
  }
  const maxAtOnce = settings?.maxConcurrentJobs ?? 1;
  const report = {
    jobs: JOBS,
    worker: WORKER,
    limits,
    maxConcurrentJobs: maxAtOnce,
    samples: [],
    activeMax: 0,
    probes: { baseline: [], load: [] },
    ended: [],
  };

  await resetWorld(true);
  await adminSettings({
    enabled: true,
    maxActiveJobsPerUser: JOBS,
    maxQueuedJobs: JOBS + 5,
    platformJobsPerDay: JOBS * 5,
  });
  const probePaths = ['/auth/me', '/connectors/available-models'];
  for (let i = 0; i < 6; i += 1)
    for (const path of probePaths)
      report.probes.baseline.push((await latencyOf(path, user.token)).ms);

  const ids = [];
  try {
    for (let i = 0; i < JOBS; i += 1) {
      const res = await startJob(user, { topic: `load check topic ${i + 1}` });
      const id = jobIdOf(res);
      if (id === null) {
        console.log(`job ${i + 1} refused: HTTP ${res.status} ${res.text.slice(0, 120)}`);
        continue;
      }
      ids.push(id);
    }
    console.log(`queued ${ids.length} of ${JOBS}`);
    const until = Date.now() + TIMEOUT_MS;
    const done = new Map();
    while (Date.now() < until && done.size < ids.length) {
      const sample = dockerSample(WORKER);
      if (sample !== null) report.samples.push(sample);
      const usage = (await call('GET', '/research/deep/admin', { token: admin })).json?.usage;
      report.activeMax = Math.max(report.activeMax, usage?.activeJobs ?? 0);
      for (const path of probePaths)
        report.probes.load.push((await latencyOf(path, user.token)).ms);
      for (const job of (await listJobs(user, '?limit=100')).json?.data ?? []) {
        if (TERMINAL.has(job.status) && ids.includes(job.id) && !done.has(job.id)) {
          done.set(job.id, job.status);
          report.ended.push({ id: job.id, status: job.status, seconds: job.activeSeconds ?? null });
        }
      }
      if (!DRAIN && done.size >= 1) break;
      await sleep(2000);
    }
  } finally {
    for (const id of ids) {
      await cancelJob(user, id).catch(() => undefined);
      await deleteJob(user, id).catch(() => undefined);
    }
    await adminSettings({
      maxActiveJobsPerUser: settings.maxActiveJobsPerUser,
      maxQueuedJobs: settings.maxQueuedJobs,
      platformJobsPerDay: settings.platformJobsPerDay,
      enabled: settings.enabled,
    }).catch(() => undefined);
  }

  const cpuPeak = Math.max(0, ...report.samples.map((s) => s.cpu));
  const memPeak = Math.max(0, ...report.samples.map((s) => s.memBytes));
  const base95 = pct(report.probes.baseline, 95);
  const load95 = pct(report.probes.load, 95);
  const checks = [
    [
      'at most the admin-set number of jobs ran at once',
      report.activeMax <= maxAtOnce,
      `peak active ${report.activeMax}, allowed ${maxAtOnce}`,
    ],
    [
      'worker CPU stayed within its limit',
      limits.cpus === null || cpuPeak <= limits.cpus * 100 * 1.1,
      `peak ${cpuPeak.toFixed(0)}% of ${limits.cpus} CPU`,
    ],
    [
      'worker memory stayed within its limit',
      limits.memoryBytes === null || memPeak <= limits.memoryBytes,
      `peak ${(memPeak / 1024 ** 3).toFixed(2)} GiB of ${limits.memoryBytes === null ? 'unlimited' : (limits.memoryBytes / 1024 ** 3).toFixed(2)} GiB`,
    ],
    [
      'the rest of the product stayed responsive (p95 under load <= max(3x baseline, baseline + 500 ms))',
      load95 === null || load95 <= Math.max(3 * base95, base95 + 500),
      `baseline p95 ${base95?.toFixed(0)} ms, under load ${load95?.toFixed(0)} ms`,
    ],
    ['every probe call answered without an error', probeFailures === 0, `${probeFailures} failed`],
  ];
  report.checks = checks.map(([label, ok, detail]) => ({ label, ok, detail }));
  for (const [label, ok, detail] of checks)
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  (${detail})`);
  const file = resolve(
    HERE,
    `../../../tmp/dr-e2e/results/load-check-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`,
  );
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`jobs ended: ${report.ended.length}; result file ${file}`);
  return checks.every(([, ok]) => ok) ? 0 : 1;
}

process.exitCode = await main();
