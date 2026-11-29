#!/usr/bin/env node
// Files stress test (2026-11-29). Local dev stack only. Seeds ~170 files (small, 1.5 MB text and
// 45 MB), then measures the list under load, during six 45 MB uploads and during six 45 MB
// downloads, sampling file-service memory. Deletes everything it created.
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/stress-files.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const BASE = process.env.LIVE_QA_BASE ?? 'https://claw.local/api/v1';
if (!BASE.includes('claw.local')) throw new Error('local dev stack only');
const SMALL = Number(process.env.STRESS_SMALL ?? 150);
const TEXTY = Number(process.env.STRESS_TEXTY ?? 10);
const BIG = Number(process.env.STRESS_BIG ?? 8);
const BIG_BYTES = 45 * 1024 * 1024;
const CHUNK_BYTES = 2 * 1024 * 1024;
const CONTAINER = 'claw-file-service';

let token = '';
const login = async () => {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  });
  token = (await res.json()).tokens?.accessToken ?? '';
  if (!token) throw new Error(`login failed ${res.status}`);
};
const statuses = new Map();
/** One request, retried only on a 429, honouring Retry-After (bounded). */
const call = async (method, path, body, { raw = false } = {}) => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const started = performance.now();
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const buffer = Buffer.from(await res.arrayBuffer());
    const ms = performance.now() - started;
    statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after') ?? 2);
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 30) * 1000));
      continue;
    }
    if (res.status === 401) {
      await login();
      continue;
    }
    let data = null;
    if (!raw) {
      try {
        data = JSON.parse(buffer.toString());
      } catch {
        data = null;
      }
    }
    return { status: res.status, data, bytes: buffer.length, ms };
  }
  return { status: 429, data: null, bytes: 0, ms: 0 };
};
const pool = async (count, concurrency, task) => {
  const out = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < count) {
        const index = next;
        next += 1;
        out[index] = await task(index);
      }
    }),
  );
  return out;
};
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.at(Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))) ?? 0;
};
const summary = (label, results) => {
  const ms = results.map((r) => r.ms);
  const ok = results.filter((r) => r.status < 300).length;
  const kb = results.reduce((s, r) => s + r.bytes, 0) / results.length / 1024;
  console.log(
    `${label}: ok ${ok}/${results.length}, p50 ${percentile(ms, 50).toFixed(0)} ms, p95 ${percentile(ms, 95).toFixed(0)} ms, max ${Math.max(...ms).toFixed(0)} ms, avg ${kb.toFixed(0)} KB`,
  );
  return { ok, p95: percentile(ms, 95) };
};
const listOnce = () => call('GET', `/files?page=${1 + Math.floor(Math.random() * 4)}&limit=20`);

/** Samples file-service memory every second until stop() is called. */
const watchMemory = () => {
  let peak = 0;
  let live = true;
  const loop = (async () => {
    while (live) {
      const { stdout } = await run('docker', [
        'stats',
        '--no-stream',
        '--format',
        '{{.MemUsage}}',
        CONTAINER,
      ]);
      const [value, unit] = [parseFloat(stdout), /GiB/u.test(stdout.split('/')[0]) ? 1024 : 1];
      peak = Math.max(peak, value * unit);
    }
  })();
  return async () => {
    live = false;
    await loop;
    return peak;
  };
};
const restarts = async () =>
  (
    await run('docker', ['inspect', '-f', '{{.RestartCount}} {{.State.OOMKilled}}', CONTAINER])
  ).stdout.trim();

const created = [];
const textOf = (bytes, label) => {
  const line = `${label}: the bridge report line about safety inspections and budgets.\n`;
  return Buffer.from(line.repeat(Math.ceil(bytes / line.length))).subarray(0, bytes);
};
const uploadSmall = async (name, bytes) => {
  const res = await call('POST', '/files/upload', {
    filename: name,
    mimeType: 'text/plain',
    sizeBytes: bytes.length,
    content: bytes.toString('base64'),
  });
  if (res.data?.id) created.push(res.data.id);
  return res;
};
const uploadChunked = async (name, bytes) => {
  const started = performance.now();
  const totalChunks = Math.ceil(bytes.length / CHUNK_BYTES);
  const init = await call('POST', '/files/upload/chunked/init', {
    filename: name,
    mimeType: 'text/plain',
    sizeBytes: bytes.length,
    totalChunks,
  });
  const uploadId = init.data?.uploadId;
  if (!uploadId) return { status: init.status, ms: performance.now() - started, bytes: 0 };
  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
    const sent = await call('POST', `/files/upload/chunked/${uploadId}/chunks/${index}`, {
      content: chunk.toString('base64'),
    });
    if (sent.status >= 300)
      return { status: sent.status, ms: performance.now() - started, bytes: 0 };
  }
  const done = await call('POST', `/files/upload/chunked/${uploadId}/complete`);
  if (done.data?.id) created.push(done.data.id);
  return {
    status: done.status,
    ms: performance.now() - started,
    bytes: bytes.length,
    id: done.data?.id,
  };
};

await login();
const before = await restarts();
const stamp = Date.now();
try {
  console.log(`seeding ${SMALL} small, ${TEXTY} text-heavy, ${BIG} x 45 MB files`);
  await pool(SMALL, 6, (i) =>
    uploadSmall(`stress-${stamp}-s${i}.txt`, textOf(2000 + i * 150, `s${i}`)),
  );
  await pool(TEXTY, 3, (i) => uploadSmall(`stress-${stamp}-t${i}.txt`, textOf(1_500_000, `t${i}`)));
  const big = textOf(BIG_BYTES, 'big');
  const seeded = await pool(BIG, 2, (i) => uploadChunked(`stress-${stamp}-b${i}.txt`, big));
  console.log(
    `seeded ${created.length} files; 45 MB upload p95 ${percentile(
      seeded.map((r) => r.ms),
      95,
    ).toFixed(0)} ms`,
  );
  await new Promise((resolve) => setTimeout(resolve, 20_000));

  for (const concurrency of [1, 10, 30]) {
    const stop = watchMemory();
    const results = await pool(150, concurrency, listOnce);
    summary(`list x150, concurrency ${concurrency}`, results);
    console.log(`   file-service peak memory ${(await stop()).toFixed(0)} MiB`);
  }

  // Six 45 MB uploads while the Files page keeps asking for the list.
  let uploading = true;
  const stopUploadMemory = watchMemory();
  const during = [];
  const hammer = Promise.all(
    Array.from({ length: 5 }, async () => {
      while (uploading) during.push(await listOnce());
    }),
  );
  const uploads = await pool(6, 6, (i) => uploadChunked(`stress-${stamp}-u${i}.txt`, big));
  uploading = false;
  await hammer;
  summary('six 45 MB uploads at once', uploads);
  summary('list during those uploads', during);
  console.log(`   file-service peak memory ${(await stopUploadMemory()).toFixed(0)} MiB`);

  // Six 45 MB downloads while listing.
  const bigIds = uploads.map((u) => u.id).filter(Boolean);
  let downloading = true;
  const stopDownloadMemory = watchMemory();
  const duringDownloads = [];
  const hammerDownloads = Promise.all(
    Array.from({ length: 5 }, async () => {
      while (downloading) duringDownloads.push(await listOnce());
    }),
  );
  const downloads = await pool(12, 6, (i) =>
    call('GET', `/files/download/${bigIds[i % bigIds.length]}`, undefined, { raw: true }),
  );
  downloading = false;
  await hammerDownloads;
  summary('twelve 45 MB downloads, 6 at once', downloads);
  summary('list during those downloads', duringDownloads);
  console.log(`   file-service peak memory ${(await stopDownloadMemory()).toFixed(0)} MiB`);
} finally {
  console.log(`cleanup: deleting ${created.length} files`);
  await pool(created.length, 4, (i) => call('DELETE', `/files/${created[i]}`));
  console.log(`restarts/OOM before: ${before}, after: ${await restarts()}`);
  console.log(`status codes: ${[...statuses].map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
