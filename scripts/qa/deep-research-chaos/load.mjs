#!/usr/bin/env node
// T7 load: 1, 2, 3 and 5 Deep research jobs at once on ONE worker with production's limits (1 CPU, 2 GB, heap 1536 MB, 256
// pids), against the fake web. The worker's jobs-at-once and the platform's concurrent jobs are set to N, everything else
// stays at its seeded default (including the fetches in flight). Measures wall time, CPU, memory, pages per minute, and
// the API's response time while the worker is busy (the stand-in for "chat latency unchanged"). Local only.
//   node load.mjs [--sizes=1,2,3,5] [--queries=30] [--pages=30] [--page-delay=150]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as rig from './lib/rig.mjs';
import { cleanSlate, jobRow, record, setTunables, summary, waitUntil } from './lib/lane.mjs';

const arg = (name, fallback) =>
  (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${fallback}`).split('=')[1];
const SIZES = arg('sizes', '1,2,3,5').split(',').map(Number);
const QUERIES = Number(arg('queries', 30));
const PAGES = Number(arg('pages', 30));
const PAGE_DELAY = Number(arg('page-delay', 150));
const LANE = 'T7';
const reason = rig.unavailableReason();
if (reason !== null) {
  console.log(`SKIPPED: ${reason}`);
  process.exit(0);
}
await rig.up();
rig.buildImage();
rig.migrate();
await rig.startApi();
await rig.registerVendors();

const pct = (values, p) =>
  values.length === 0
    ? null
    : [...values].sort((a, b) => a - b)[
        Math.min(values.length - 1, Math.floor((p / 100) * values.length))
      ];
const mb = (bytes) => Math.round(bytes / 1024 / 1024);
async function apiLatency() {
  const started = performance.now();
  const res = await rig
    .api('GET', '/research/deep/eligibility', {
      token: rig.userToken('pro-latency-probe'),
      timeout: 20_000,
    })
    .catch(() => ({ status: 0 }));
  return { ms: performance.now() - started, ok: res.status === 200 };
}

const table = [];
for (const n of SIZES) {
  const writer = await cleanSlate({ tunables: { 'research.deepWorker.jobsAtOnce': n } });
  await rig.setSettings({ maxConcurrentJobs: n, maxActiveJobsPerUser: 1 });
  await rig.world('/chaos', 'POST', { pageDelayMs: PAGE_DELAY });
  const baseline = [];
  for (let i = 0; i < 8; i += 1) baseline.push((await apiLatency()).ms);
  const ids = [];
  for (let i = 0; i < n; i += 1) {
    const res = await rig.startJob(`pro-load-${n}-${i}`, {
      maxQueries: QUERIES,
      maxPages: PAGES,
      maxMinutes: 20,
    });
    if (res.status !== 202)
      throw new Error(`start refused: ${res.status} ${res.text.slice(0, 200)}`);
    ids.push(res.json.id);
  }
  rig.startWorker('wa');
  const t0 = Date.now();
  const samples = [];
  const latency = [];
  let failedProbes = 0;
  let allDone = false;
  const timeoutAt = t0 + 30 * 60_000;
  while (!allDone && Date.now() < timeoutAt) {
    const sample = rig.stats('wa');
    if (sample !== null) samples.push({ t: Date.now() - t0, ...sample });
    const probe = await apiLatency();
    latency.push(probe.ms);
    if (!probe.ok) failedProbes += 1;
    allDone = ids.every((id) => rig.TERMINAL.has(jobRow(id)?.status));
    await rig.sleep(2000);
  }
  const wall = Math.round((Date.now() - t0) / 1000);
  const inspect = JSON.parse(rig.docker(['inspect', rig.N('wa'), '--format', '{{json .State}}']));
  const rows = ids.map((id) => jobRow(id));
  const cpus = samples.map((s) => s.cpu);
  const mems = samples.map((s) => s.memBytes);
  const pagesRead = rows.reduce((sum, r) => sum + (r?.pagesRead ?? 0), 0);
  const entry = {
    jobs: n,
    allEnded: allDone,
    wallSeconds: wall,
    statuses: rows.map((r) => r?.status).join(','),
    jobSeconds: rows.map((r) =>
      r?.finishedAt && r?.startedAt
        ? Math.round((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000)
        : null,
    ),
    pagesRead,
    pagesPerMinute: Math.round((pagesRead / Math.max(wall, 1)) * 60),
    resumes: rows.reduce((sum, r) => sum + (r?.resumeCount ?? 0), 0),
    cpuAvgPct: Math.round(cpus.reduce((a, b) => a + b, 0) / Math.max(cpus.length, 1)),
    cpuP95Pct: Math.round(pct(cpus, 95) ?? 0),
    memPeakMb: mb(Math.max(0, ...mems)),
    memAvgMb: mb(mems.reduce((a, b) => a + b, 0) / Math.max(mems.length, 1)),
    memLimitMb: 2048,
    oomKilled: inspect.OOMKilled,
    workerRestarts: Number(rig.docker(['inspect', rig.N('wa'), '--format', '{{.RestartCount}}'])),
    apiBaselineP95Ms: Math.round(pct(baseline, 95) ?? 0),
    apiUnderLoadP50Ms: Math.round(pct(latency, 50) ?? 0),
    apiUnderLoadP95Ms: Math.round(pct(latency, 95) ?? 0),
    apiFailedProbes: failedProbes,
    samples: samples.length,
  };
  table.push(entry);
  console.log(JSON.stringify(entry));
  record(
    LANE,
    `load ${n} job(s): all ended, no out-of-memory kill, memory under the 2 GB limit`,
    allDone && !inspect.OOMKilled && entry.memPeakMb < 1900 && entry.workerRestarts === 0,
    entry,
  );
  rig.removeContainer('wa');
  await writer.close();
}
mkdirSync(join(rig.TMP, 'reports'), { recursive: true });
writeFileSync(join(rig.TMP, 'reports', 'load.json'), JSON.stringify(table, null, 2));
console.log('\njobs  wall(s)  pages/min  cpu avg/p95  mem peak MB  api p95 ms (base -> load)');
for (const row of table)
  console.log(
    `${String(row.jobs).padStart(4)}  ${String(row.wallSeconds).padStart(7)}  ${String(row.pagesPerMinute).padStart(9)}  ${row.cpuAvgPct}%/${row.cpuP95Pct}%  ${String(row.memPeakMb).padStart(11)}  ${row.apiBaselineP95Ms} -> ${row.apiUnderLoadP95Ms}`,
  );
process.exit(summary({ report: 'tmp/dr-fin/reports/load.json' }));
