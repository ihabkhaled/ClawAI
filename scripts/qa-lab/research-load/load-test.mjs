#!/usr/bin/env node
// Bounded load test of the research path (search, page fetch) and of chat with
// research, in concurrency steps: p50/p95, errors, and the memory of the research
// and chat containers. Local stack only, free search provider only.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  assertLocalBase,
  gitState,
  paidSearchUnits,
  parseDockerStats,
  serviceStarts,
} from '../research-eval/lib/environment.mjs';
import { waitForStack } from '../research-eval/lib/health.mjs';
import { acquireLock, SERPAPI_USD_PER_SEARCH, SpendLedger } from '../research-eval/lib/ledger.mjs';
import { withEvalUser } from '../research-eval/lib/session.mjs';
import {
  buildLoadReport,
  FREE_PROVIDER_KINDS,
  parseLoadArgs,
  peakMemory,
  stopReason,
  summarizeStep,
} from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const RESULTS_DIR = path.join(HERE, '..', 'results');
const CONTAINERS = ['claw-research-service', 'claw-chat-service-1'];
const SAMPLE_EVERY_MS = 2000;
const PAUSE_BETWEEN_STEPS_MS = 5000;
const IDLE_SETTLE_MS = 30_000;
const CHAT_TIMEOUT_MS = 240_000;

const QUERIES = [
  'Nile river length',
  'Alan Turing biography',
  'TypeScript release notes',
  'Cairo weather climate',
  'HTTP 429 too many requests meaning',
  'PostgreSQL index types',
  'solar panel efficiency record',
  'Olympic Games host cities',
];
/** Stable public pages. The product caches a page for 15 minutes, so repeats stay off the site. */
const PAGES = ['Nile', 'Cairo', 'Alan_Turing', 'TypeScript', 'PostgreSQL', 'Madrid'].map(
  (title) => `https://en.wikipedia.org/wiki/${title}`,
);

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function dockerSample() {
  try {
    const { stdout } = await run(
      'docker',
      ['stats', '--no-stream', '--format', '{{.Name}}|{{.MemUsage}}|{{.CPUPerc}}', ...CONTAINERS],
      { timeout: 15_000 },
    );
    return parseDockerStats(stdout);
  } catch {
    return {};
  }
}

/** Samples container memory until `stop()` is awaited. */
function startSampler() {
  const samples = [];
  let running = true;
  const loop = (async () => {
    while (running) {
      samples.push(await dockerSample());
      await sleep(SAMPLE_EVERY_MS);
    }
  })();
  return {
    stop: async () => {
      running = false;
      await loop;
      return samples;
    },
  };
}

async function timed(work) {
  const started = Date.now();
  try {
    const result = await work();
    return { ms: Date.now() - started, ...result };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 120) : 'error';
    return { ms: Date.now() - started, ok: false, status: 0, error: message };
  }
}

const errorCode = (body) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
  return /"code":"([A-Z0-9_]+)"/u.exec(text)?.[1];
};

function apiOutcome(res) {
  const code = res.ok ? undefined : errorCode(res.body);
  return {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : `HTTP ${res.status}${code ? ` ${code}` : ''}`,
  };
}

function requestFor(target, client, provider, opts) {
  if (target === 'search') {
    return async (i) =>
      apiOutcome(
        await client.api(
          'POST',
          '/research/search',
          {
            query: `${QUERIES[i % QUERIES.length]} ${i}`,
            providerId: provider.id,
            maxResults: 5,
          },
          { retries: 0 },
        ),
      );
  }
  if (target === 'fetch') {
    return async (i) =>
      apiOutcome(
        await client.api(
          'POST',
          '/research/fetch',
          { url: PAGES[i % PAGES.length] },
          { retries: 0 },
        ),
      );
  }
  return (i) => chatWithResearch(client, provider, opts.model, i);
}

/** One chat turn with research on, answered by a free model through the free provider. */
async function chatWithResearch(client, provider, model, i) {
  client.assertFree('OLLAMA');
  const thread = await client.api(
    'POST',
    '/chat-threads',
    {
      title: `RESEARCH-LOAD-${i}`,
      routingMode: 'MANUAL_MODEL',
      preferredProvider: 'OLLAMA',
      preferredModel: model,
      useMemory: false,
      useContext: false,
      maxTokens: 400,
    },
    { retries: 0 },
  );
  if (!thread.ok) return apiOutcome(thread);
  try {
    const sent = await client.api(
      'POST',
      '/chat-messages',
      {
        threadId: thread.body.id,
        content: `In two sentences, what do current sources say about: ${QUERIES[i % QUERIES.length]}?`,
        routingMode: 'MANUAL_MODEL',
        provider: 'OLLAMA',
        model,
        // An explicit free provider: the paid Google route is not used.
        researchMode: 'SEARCH_FETCH',
        researchProviderId: provider.id,
      },
      { retries: 0 },
    );
    if (!sent.ok) return apiOutcome(sent);
    const reply = await client.awaitAssistant(thread.body.id, 0, { timeoutMs: CHAT_TIMEOUT_MS });
    if (!reply.ok) return { ok: false, status: 0, error: 'no reply in time' };
    const rows = await client.listAllMessages(thread.body.id);
    const items = rows.find((m) => m.role === 'USER')?.metadata?.research?.bundle?.items;
    // An answer without evidence is a failed research turn, even though chat answered.
    return Array.isArray(items) && items.length > 0
      ? { ok: true, status: 200 }
      : { ok: false, status: 200, error: 'answered without research evidence' };
  } finally {
    await client.deleteThread(thread.body.id).catch(() => undefined);
  }
}

async function runStep(client, target, concurrency, count, request) {
  const sampler = startSampler();
  const started = Date.now();
  let offset = 0;
  const samples = await client.pool(
    Array.from({ length: count }, () => offset++),
    concurrency,
    (i) => timed(() => request(i + concurrency * 100)),
  );
  const wallMs = Date.now() - started;
  const memory = peakMemory(await sampler.stop());
  return { ...summarizeStep(target, concurrency, samples, wallMs), memory };
}

async function freeProvider(client) {
  const res = await client.api('GET', '/research/search-providers');
  const list = Array.isArray(res.body) ? res.body : (res.body?.data ?? []);
  const free = list.find(
    (p) => FREE_PROVIDER_KINDS.has(p.kind) && p.enabled !== false && p.status !== 'DISABLED',
  );
  if (!free) throw new Error('no free search provider enabled: load testing a paid one is refused');
  return { free, paid: list.find((p) => p.kind === 'SERPAPI') ?? null };
}

async function drive(client, opts, userId, report, outDir) {
  await waitForStack(client);
  const { free, paid } = await freeProvider(client);
  report.provider = `${free.name} (${free.kind})`;
  const readPaid = () => (paid ? paidSearchUnits({ userId, providerId: paid.id }) : 0);
  const ledger = new SpendLedger(
    path.resolve(opts.ledger ?? path.join(RESULTS_DIR, 'research-spend-ledger.json')),
  );
  report.idleBefore = (await dockerSample()) ?? {};
  const since = new Date().toISOString();
  let abortAll = false;
  for (const target of opts.targets) {
    if (abortAll) break;
    const steps = target === 'chat' ? opts.chatSteps : opts.steps;
    const count = target === 'chat' ? opts.chatRequests : opts.requests;
    const request = requestFor(target, client, free, opts);
    for (const concurrency of steps) {
      const waited = await waitForStack(client);
      if (waited > 15_000)
        report.notes.push(`waited ${Math.round(waited / 1000)} s for the stack before ${target}`);
      const startedAt = new Date().toISOString();
      const step = await runStep(client, target, concurrency, count, request);
      step.restarts = Object.fromEntries(
        CONTAINERS.map((name) => [name, serviceStarts(name, startedAt)]),
      );
      if (Object.values(step.restarts).some((n) => n > 0))
        report.notes.push(
          `DISTURBED: ${target} x${concurrency} ran while a service restarted (${JSON.stringify(step.restarts)})`,
        );
      report.steps.push(step);
      console.log(
        `${target} x${concurrency}: ok ${step.ok}/${step.requests} p50 ${step.p50Ms} p95 ${step.p95Ms} ms ${JSON.stringify(step.errors)} mem ${JSON.stringify(step.memory)}`,
      );
      const paidNow = readPaid();
      if (paidNow !== null && paidNow > 0) {
        const key = `load:${Date.now()}`;
        ledger.reserve(key, 0);
        ledger.settle(key, paidNow * SERPAPI_USD_PER_SEARCH, {
          kind: 'load-unexpected',
          paidSearches: paidNow,
        });
        report.notes.push(`STOPPED: ${paidNow} paid searches were caused`);
        abortAll = true;
        break;
      }
      const stop = stopReason(step, {
        researchContainer: CONTAINERS[0],
        memoryLimitMiB: opts.memoryLimitMiB,
      });
      if (stop) {
        report.notes.push(`STOPPED (${stop.scope}): ${stop.why}`);
        abortAll = stop.scope === 'all';
        break;
      }
      await sleep(PAUSE_BETWEEN_STEPS_MS);
    }
  }
  report.paidSearches = readPaid();
  if (report.paidSearches === null)
    report.notes.push('paid-search meter not readable: free provider enforced, count unverified');
  await sleep(IDLE_SETTLE_MS);
  report.idleAfter = await dockerSample();
  report.notes.push(
    `service restarts during the whole test: ${JSON.stringify(Object.fromEntries(CONTAINERS.map((n) => [n, serviceStarts(n, since)])))}`,
  );
  report.headAtEnd = gitState(REPO).head;
  fs.writeFileSync(path.join(outDir, 'load.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(outDir, 'load.md'), buildLoadReport(report));
}

async function main() {
  const opts = parseLoadArgs(process.argv.slice(2));
  const client = await import('../client.mjs');
  assertLocalBase(client.BASE);
  const stamp = new Date().toISOString();
  const outDir = path.resolve(
    opts.out ?? path.join(RESULTS_DIR, `RESEARCH-LOAD-${stamp.replace(/[:.]/g, '-')}`),
  );
  fs.mkdirSync(outDir, { recursive: true });
  const report = {
    stamp,
    head: gitState(REPO).head,
    base: client.BASE,
    model: `OLLAMA/${opts.model}`,
    containers: CONTAINERS,
    steps: [],
    notes: [],
  };
  const ledgerFile = path.resolve(
    opts.ledger ?? path.join(RESULTS_DIR, 'research-spend-ledger.json'),
  );
  const release = acquireLock(ledgerFile);
  try {
    await withEvalUser(client, { tag: 'research-load' }, (session) =>
      drive(client, opts, session.id, report, outDir),
    );
  } finally {
    release();
  }
  console.log(`done. ${path.join(outDir, 'load.md')}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
