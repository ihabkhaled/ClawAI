#!/usr/bin/env node
// Research-engine evaluation runner and scorer over the golden set in ./cases.
// Per case: did AUTO research fire when it should, how deep did it go, do the [n]
// markers link to real sources (checked through the product's own fetch route),
// are quoted passages on those pages, what does a judge model think of the answer,
// what did it cost and how long did it take. Resumable, with a hard spend cap.
// Hard rule inherited from ../client.mjs: only PAYG-exempt OLLAMA/LLAMACPP
// models ever execute, for the answer AND for the judge.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadCases, tally } from './lib/cases.mjs';
import { interleave, stratifiedSample } from './lib/sample.mjs';
import { countCitations, extractResearch, score } from './lib/signals.mjs';
import { checkCitations, parseMarkers } from './lib/citations.mjs';
import { buildJudgePrompt, JUDGE_SYSTEM_PROMPT, parseJudgeReply } from './lib/judge.mjs';
import {
  acquireLock,
  effectiveCap,
  estimatedPaidSearches,
  SERPAPI_USD_PER_SEARCH,
  SpendCapError,
  SpendLedger,
  worstCaseCaseUsd,
} from './lib/ledger.mjs';
import { buildSummary } from './lib/report.mjs';
import { appendRow, pendingWork, readRows, readRun, writeManifest } from './lib/run-store.mjs';
import { assertLocalBase, gitState, paidSearchUnits, serviceStarts } from './lib/environment.mjs';
import { withEvalUser } from './lib/session.mjs';
import {
  addCounts,
  isEmptyResearch,
  isQuotaError,
  retryThroughRestart,
  waitForStack,
} from './lib/health.mjs';

export { countCitations, extractResearch, score };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const CASES_DIR = path.join(HERE, 'cases');
const RESULTS_DIR = path.join(HERE, '..', 'results');
const DEFAULT_LEDGER = path.join(RESULTS_DIR, 'research-spend-ledger.json');
const WATCHED_PATHS = ['apps/claw-research-service', 'apps/claw-chat-service'];
const WATCHED_CONTAINERS = ['claw-research-service', 'claw-chat-service-1'];
const ANSWER_TIMEOUT_MS = 240_000;
const JUDGE_TIMEOUT_MS = 120_000;
const FETCH_CHECK_TIMEOUT_MS = 20_000;
const MAX_CONCURRENCY = 3;
const MAX_ATTEMPTS = 2;

const FLAGS = {
  '--dry-run': ['dryRun', 'flag'],
  '--keep-threads': ['keepThreads', 'flag'],
  '--report-only': ['reportOnly', 'flag'],
  '--throwaway-user': ['throwawayUser', 'flag'],
  '--no-judge': ['noJudge', 'flag'],
  '--no-citations': ['noCitations', 'flag'],
  '--limit': ['limit', 'int'],
  '--sample': ['sample', 'int'],
  '--seed': ['seed', 'text'],
  '--lang': ['lang', 'text'],
  '--category': ['category', 'text'],
  '--concurrency': ['concurrency', 'int'],
  '--provider': ['provider', 'text'],
  '--model': ['model', 'text'],
  '--judge-model': ['judgeModel', 'text'],
  '--out': ['out', 'text'],
  '--ledger': ['ledger', 'text'],
  '--max-usd': ['maxUsd', 'number'],
  '--serp-usd': ['serpUsd', 'number'],
  '--meter': ['meter', 'text'],
};

export function parseArgs(argv) {
  const opts = {
    dryRun: false,
    keepThreads: false,
    reportOnly: false,
    throwawayUser: false,
    noJudge: false,
    noCitations: false,
    limit: null,
    sample: null,
    seed: 'b9',
    lang: null,
    category: null,
    concurrency: 2,
    provider: 'OLLAMA',
    model: 'gpt-oss:20b',
    judgeModel: 'deepseek-v4.1-flash',
    out: null,
    ledger: DEFAULT_LEDGER,
    maxUsd: null,
    serpUsd: SERPAPI_USD_PER_SEARCH,
    meter: 'docker',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const spec = FLAGS[argv[i]];
    if (!spec) throw new Error(`unknown flag ${argv[i]}`);
    const [key, kind] = spec;
    if (kind === 'flag') {
      opts[key] = true;
      continue;
    }
    if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`);
    const raw = argv[(i += 1)];
    if (kind === 'text') opts[key] = raw;
    else {
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || (kind === 'int' && !Number.isInteger(value)))
        throw new Error(`${argv[i - 1]} needs a ${kind === 'int' ? 'whole ' : ''}number >= 0`);
      opts[key] = value;
    }
  }
  for (const key of ['limit', 'sample'])
    if (opts[key] === 0) throw new Error(`--${key} must be at least 1`);
  opts.concurrency = Math.min(MAX_CONCURRENCY, Math.max(1, opts.concurrency));
  if (opts.serpUsd < SERPAPI_USD_PER_SEARCH)
    throw new Error(`--serp-usd may not go below the list price ${SERPAPI_USD_PER_SEARCH}`);
  if (!['docker', 'off'].includes(opts.meter)) throw new Error('--meter must be docker or off');
  return opts;
}

export function selectCases(cases, opts) {
  let selected = cases;
  if (opts.lang) selected = selected.filter((c) => c.lang === opts.lang);
  if (opts.category) selected = selected.filter((c) => c.category === opts.category);
  selected =
    opts.sample === null
      ? interleave(selected)
      : stratifiedSample(selected, opts.sample, opts.seed);
  return opts.limit === null ? selected : selected.slice(0, opts.limit);
}

function printCounts(cases) {
  console.log(`cases: ${cases.length}`);
  for (const [title, key] of [
    ['languages', 'lang'],
    ['categories', 'category'],
    ['expectation (research)', (c) => c.expect?.research],
  ]) {
    const rows = tally(cases, key);
    console.log(`\n${title} (${rows.length}):`);
    for (const [k, n] of rows) console.log(`  ${String(k).padEnd(20)} ${n}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latest = (rows, role) => [...rows].reverse().find((m) => m.role === role) ?? null;
const toTime = (value) => (value ? Date.parse(value) : Number.NaN);

/** One send, retried once only when the server never accepted it (429). */
async function sendOnce(client, body) {
  const first = await client.api('POST', '/chat-messages', body, { retries: 0 });
  if (first.ok || first.status !== 429) return first;
  await sleep(20_000);
  return client.api('POST', '/chat-messages', body, { retries: 0 });
}

/** Creates a thread, sends one message, waits for the answer, returns both rows. */
async function askProduct(client, { title, provider, model, content, thread = {}, send = {} }) {
  client.assertFree(provider);
  const created = await client.api(
    'POST',
    '/chat-threads',
    {
      title,
      routingMode: 'MANUAL_MODEL',
      preferredProvider: provider,
      preferredModel: model,
      // Memory and context packs off: one case must never feed the next.
      useMemory: false,
      useContext: false,
      ...thread,
    },
    { retries: 0 },
  );
  if (!created.ok) throw new Error(`thread ${created.status}`);
  const threadId = created.body.id;
  const startedAt = Date.now();
  const sent = await sendOnce(client, {
    threadId,
    content,
    routingMode: 'MANUAL_MODEL',
    provider,
    model,
    ...send,
  });
  if (!sent.ok)
    return {
      threadId,
      error: `send ${sent.status} ${JSON.stringify(sent.body).slice(0, 200)}`,
    };
  const reply = await client.awaitAssistant(threadId, 0, {
    timeoutMs: send.timeoutMs ?? ANSWER_TIMEOUT_MS,
  });
  if (!reply.ok) return { threadId, error: `no reply (${reply.reason}) ${reply.waitedMs} ms` };
  const latencyMs = Date.now() - startedAt;
  const rows = await client.listAllMessages(threadId);
  const user = latest(rows, 'USER');
  const assistant = latest(rows, 'ASSISTANT') ?? reply.message;
  return { threadId, user, assistant, latencyMs };
}

async function runChat(client, c, opts) {
  const turn = await askProduct(client, {
    title: `RESEARCH-EVAL-${c.id}`,
    provider: opts.provider,
    model: opts.model,
    content: c.text,
    send: { researchMode: 'AUTO' },
  });
  try {
    if (turn.error) return { status: 'error', error: turn.error };
    const research = extractResearch(turn.user, turn.assistant);
    const answer = String(turn.assistant.content ?? '');
    const stored = Array.isArray(turn.assistant.metadata?.citations)
      ? turn.assistant.metadata.citations
      : [];
    const server = toTime(turn.assistant.createdAt) - toTime(turn.user?.createdAt);
    return {
      status: 'scored',
      answer,
      storedCitations: stored,
      researchRan: research.ran,
      depth: research.depth,
      sources: research.sources,
      queries: research.queries,
      pagesRead: research.pagesRead,
      providers: research.providers,
      providerFailures: research.providerFailures,
      warningCount: research.warningCount,
      fetchWallMs: research.fetchWallMs,
      latencyMs: turn.latencyMs,
      serverMs: Number.isFinite(server) && server >= 0 ? server : null,
      inputTokens: turn.assistant.inputTokens ?? null,
      outputTokens: turn.assistant.outputTokens ?? null,
      modelUsd: Number(turn.assistant.estimatedCost ?? 0) || 0,
      respondedModel: `${turn.assistant.provider}/${turn.assistant.model}`,
    };
  } finally {
    if (!opts.keepThreads) await client.deleteThread(turn.threadId).catch(() => undefined);
  }
}

function productFetch(client) {
  return (url) =>
    retryThroughRestart(
      () =>
        client.api(
          'POST',
          '/research/fetch',
          { url, timeoutMs: FETCH_CHECK_TIMEOUT_MS },
          { retries: 0 },
        ),
      () => waitForStack(client),
    );
}

async function judgeAnswer(client, c, row, evidence, opts) {
  const prompt = buildJudgePrompt({
    testCase: c,
    answer: row.answer,
    citations: row.storedCitations,
    citedNumbers: parseMarkers(row.answer).numbers,
    evidence,
    today: new Date().toISOString().slice(0, 10),
  });
  const usage = { judgeInputTokens: 0, judgeOutputTokens: 0, judgeUsd: 0 };
  let verdict = { valid: false, why: 'not run' };
  for (let attempt = 0; attempt < 2 && !verdict.valid; attempt += 1) {
    const turn = await askProduct(client, {
      title: `RESEARCH-EVAL-JUDGE-${c.id}`,
      provider: opts.provider,
      model: opts.judgeModel,
      content: prompt,
      thread: { systemPrompt: JUDGE_SYSTEM_PROMPT, temperature: 0 },
      send: { researchMode: 'NONE', timeoutMs: JUDGE_TIMEOUT_MS },
    });
    await client.deleteThread(turn.threadId).catch(() => undefined);
    if (turn.error) {
      verdict = { valid: false, why: turn.error };
      continue;
    }
    usage.judgeInputTokens += turn.assistant.inputTokens ?? 0;
    usage.judgeOutputTokens += turn.assistant.outputTokens ?? 0;
    usage.judgeUsd += Number(turn.assistant.estimatedCost ?? 0) || 0;
    // A judge that browsed the web is grading something else: discard it.
    verdict = extractResearch(turn.user, turn.assistant).ran
      ? { valid: false, why: 'judge turn ran research' }
      : parseJudgeReply(turn.assistant.content);
  }
  return { judge: verdict, ...usage };
}

/** Citation check, deterministic verdicts and the judge for one answered row. */
async function scoreRow(client, c, row, opts) {
  const out = { ...row, citations: countCitations(row.answer) };
  let evidence = [];
  if (!opts.noCitations) {
    const check = await checkCitations({
      answer: out.answer,
      question: c.text,
      citations: out.storedCitations,
      fetchSource: productFetch(client),
    });
    const { evidence: pages, ...stored } = check;
    evidence = pages;
    out.citationCheck = stored;
  }
  Object.assign(out, score(c, { ...out, ran: out.researchRan }));
  if (!opts.noJudge) {
    // A failed judge keeps the measured answer: a resumed run grades it again.
    const failed = (error) => ({ judge: { valid: false, why: String(error?.message ?? error) } });
    Object.assign(out, await judgeAnswer(client, c, out, evidence, opts).catch(failed));
  }
  return out;
}

/** Paid searches: the local usage ledger when readable, else an upper bound. */
function createCostMeter({ userId, providerId, enabled }) {
  const read = () => (enabled && providerId ? paidSearchUnits({ userId, providerId }) : null);
  const initial = read();
  // A user with earlier searches is charged only for the ones this run causes.
  let accounted = initial ?? 0;
  return {
    available: initial !== null,
    take(row) {
      const total = read();
      if (total === null)
        return { paidSearches: estimatedPaidSearches(row), paidSearchSource: 'upper-bound' };
      const delta = Math.max(0, total - accounted);
      accounted = Math.max(accounted, total);
      return { paidSearches: delta, paidSearchSource: 'measured' };
    },
  };
}

/**
 * One answer, measured on a healthy stack. An answer lost to an outage (error, or
 * research that returned nothing at all) is measured once more; the second result
 * stands, whatever it is, and the row says it was retried.
 */
async function measureAnswer(context, c) {
  const { client, opts } = context;
  let waitedMs = 0;
  for (let attempt = 1; ; attempt += 1) {
    let result;
    waitedMs += await waitForStack(client);
    try {
      result = await runChat(client, c, opts);
    } catch (error) {
      result = { status: 'error', error: error instanceof Error ? error.message : String(error) };
    }
    const lost = result.status === 'error' || isEmptyResearch(result);
    if (!lost || attempt === MAX_ATTEMPTS || isQuotaError(result.error))
      return { ...result, attempts: attempt, stackWaitMs: waitedMs };
    console.log(`  ${c.id}: lost (${result.error ?? 'research returned nothing'}), one retry`);
  }
}

async function processCase(context, c, previous) {
  const { client, opts, ledger, meter, outDir, runId } = context;
  const key = `${runId}:${c.id}:${Date.now()}`;
  ledger.reserve(key, worstCaseCaseUsd(opts.serpUsd));
  let row;
  try {
    const base = previous ?? (await measureAnswer(context, c));
    row = {
      id: c.id,
      lang: c.lang,
      category: c.category,
      expect: c.expect,
      ...base,
    };
    if (row.status === 'scored') {
      await waitForStack(client);
      row = await scoreRow(client, c, row, opts);
    }
  } catch (error) {
    row = {
      id: c.id,
      lang: c.lang,
      category: c.category,
      expect: c.expect,
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
  }
  // A re-judged row already paid for its searches; only a fresh answer searches.
  const searches = previous
    ? { paidSearches: previous.paidSearches ?? 0, paidSearchSource: previous.paidSearchSource }
    : meter.take({ researchRan: row.researchRan ?? true, depth: row.depth ?? 5 });
  // An estimate covers every attempt: the lost one may have searched too.
  if (!previous && searches.paidSearchSource === 'upper-bound')
    searches.paidSearches *= row.attempts ?? MAX_ATTEMPTS;
  const newSearches = previous ? 0 : searches.paidSearches;
  const usd =
    newSearches * opts.serpUsd + (previous ? 0 : (row.modelUsd ?? 0)) + (row.judgeUsd ?? 0);
  ledger.settle(key, usd, { kind: 'eval-case', caseId: c.id, paidSearches: newSearches });
  const stored = {
    ...row,
    ...searches,
    usd: (previous?.usd ?? 0) + usd,
    at: new Date().toISOString(),
  };
  appendRow(outDir, stored);
  return stored;
}

function describe(row) {
  if (row.status === 'error') return `ERROR ${row.error}`;
  const failed = Object.entries(row.checks)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const judge = row.judge
    ? row.judge.valid
      ? `judge ${row.judge.overall}/10`
      : 'judge invalid'
    : '';
  const verdict = row.pass ? 'pass' : `FAIL ${row.kind ?? failed.join(',')}`;
  return `${verdict} research=${row.researchRan} ${row.serverMs ?? row.latencyMs}ms ${judge}`;
}

function buildManifest(opts, selected, base) {
  const git = gitState(REPO, WATCHED_PATHS);
  const stamp = new Date().toISOString();
  return {
    stamp,
    head: git.head,
    dirtyAtStart: git.dirty,
    base,
    model: `${opts.provider}/${opts.model}`,
    judgeModel: opts.noJudge ? null : `${opts.provider}/${opts.judgeModel}`,
    sample:
      opts.sample === null
        ? `${selected.length} cases (filters lang=${opts.lang ?? 'all'}, category=${opts.category ?? 'all'}, limit=${opts.limit ?? 'none'})`
        : `stratified ${selected.length} (seed ${opts.seed})`,
    caseIds: selected.map((c) => c.id),
    serpUsd: opts.serpUsd,
    capUsd: effectiveCap(opts.maxUsd),
    resumes: [],
  };
}

function environmentLines(manifest) {
  const dirty = Object.entries(manifest.dirtyAtStart ?? {})
    .map(([dir, n]) => `${dir}: ${n} uncommitted files`)
    .join('; ');
  const starts = Object.entries(manifest.serviceStarts ?? {})
    .map(([name, n]) => `${name} restarted ${n ?? '?'} times`)
    .join('; ');
  return [
    `target: ${manifest.base} (dev containers hot-reload the shared working tree)`,
    `working tree at start: ${dirty || 'n/a'}`,
    `during the run: ${starts || 'n/a'}`,
    `paid-search meter: ${manifest.meter ?? 'n/a'}`,
    ...(manifest.resumes ?? []).map((r) => `resumed ${r.at} at HEAD ${r.head}`),
    // Written into run.json by whoever ran it: anything that changed what was measured.
    ...(manifest.notes ?? []),
  ];
}

async function findPaidProvider(client) {
  const res = await client.api('GET', '/research/search-providers');
  const list = Array.isArray(res.body) ? res.body : (res.body?.data ?? []);
  return list.find((p) => p.kind === 'SERPAPI')?.id ?? null;
}

async function execute(context, manifest, cases) {
  const { client, opts, ledger, meter, outDir } = context;
  const byId = new Map(cases.map((c) => [c.id, c]));
  const work = pendingWork(manifest.caseIds, readRows(path.join(outDir, 'results.jsonl')), {
    judge: !opts.noJudge,
  });
  const queue = [
    ...work.run.map((id) => ({ id, previous: null })),
    ...work.rejudge.map((id) => ({ id, previous: work.latest.get(id) })),
  ];
  console.log(
    `${manifest.caseIds.length} cases in the run; ${work.run.length} to run, ${work.rejudge.length} to re-judge; meter ${meter.available ? 'measured' : 'upper-bound'}; spent so far ${ledger.spent().toFixed(4)} of ${ledger.capUsd} USD`,
  );
  let done = 0;
  let capHit = null;
  await client.pool(queue, opts.concurrency, async ({ id, previous }) => {
    const c = byId.get(id);
    if (capHit !== null || !c) return;
    try {
      const row = await processCase(context, c, previous);
      done += 1;
      console.log(`[${done}/${queue.length}] ${id} ${describe(row)}`);
      if (isQuotaError(row.error) || isQuotaError(row.judge?.why))
        capHit = 'the test user ran out of plan quota; run the same --out again to resume';
    } catch (error) {
      if (!(error instanceof SpendCapError)) throw error;
      capHit = `spend cap: ${error.message}`;
    }
  });
  if (capHit !== null) console.log(`STOPPED: ${capHit}`);
  // Searches that finished after their case was settled still count against the cap.
  const late = meter.take({ researchRan: false, depth: 0 });
  if (late.paidSearches > 0) {
    const key = `${context.runId}:reconcile:${Date.now()}`;
    ledger.reserve(key, 0);
    ledger.settle(key, late.paidSearches * opts.serpUsd, {
      kind: 'reconcile',
      paidSearches: late.paidSearches,
    });
  }
}

function finishReport(outDir, manifest) {
  const { rows } = readRun(outDir);
  const latestRows = [...new Map(rows.map((r) => [r.id, r])).values()];
  fs.writeFileSync(
    path.join(outDir, 'summary.md'),
    buildSummary(latestRows, { ...manifest, environment: environmentLines(manifest) }),
  );
}

async function runWithUser(client, opts, outDir, manifest, cases, userId) {
  const ledger = new SpendLedger(path.resolve(opts.ledger), { capUsd: opts.maxUsd });
  // Before the provider lookup: a restarting research-service would hide the meter.
  await waitForStack(client);
  const meter = createCostMeter({
    userId,
    providerId: await findPaidProvider(client),
    enabled: opts.meter === 'docker',
  });
  manifest.meter = meter.available
    ? 'measured from the local usage ledger'
    : 'upper-bound estimate (usage ledger not readable)';
  writeManifest(outDir, manifest);
  const since = new Date().toISOString();
  const context = { client, opts, ledger, meter, outDir, runId: path.basename(outDir) };
  try {
    await execute(context, manifest, cases);
  } finally {
    manifest.headAtEnd = gitState(REPO).head;
    manifest.serviceStarts = addCounts(
      manifest.serviceStarts,
      Object.fromEntries(WATCHED_CONTAINERS.map((name) => [name, serviceStarts(name, since)])),
    );
    manifest.ledgerSpentUsd = ledger.spent();
    writeManifest(outDir, manifest);
    finishReport(outDir, manifest);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { cases, errors, files } = loadCases(CASES_DIR);

  if (opts.dryRun) {
    console.log(`research-eval dry run: ${files.length} case files`);
    printCounts(cases.filter((c) => c && c.expect));
    if (errors.length > 0) {
      console.error(`\n${errors.length} problem(s):`);
      for (const e of errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    if (opts.sample !== null) {
      console.log(`\nsample of ${opts.sample} (seed ${opts.seed}):`);
      printCounts(selectCases(cases, opts));
    }
    console.log('\nOK: every case is valid, ids are unique.');
    return;
  }
  if (errors.length > 0) throw new Error(`case files invalid (${errors.length}); run --dry-run`);

  if (opts.reportOnly) {
    if (!opts.out) throw new Error('--report-only needs --out <run directory>');
    const dir = path.resolve(opts.out);
    finishReport(dir, readRun(dir).manifest);
    console.log(`done. ${path.join(dir, 'summary.md')}`);
    return;
  }

  const client = await import('../client.mjs');
  assertLocalBase(client.BASE);
  client.assertFree(opts.provider);

  const outDir = path.resolve(
    opts.out ??
      path.join(RESULTS_DIR, `RESEARCH-EVAL-${new Date().toISOString().replace(/[:.]/g, '-')}`),
  );
  let manifest;
  if (fs.existsSync(path.join(outDir, 'run.json'))) {
    manifest = readRun(outDir).manifest;
    const model = `${opts.provider}/${opts.model}`;
    if (manifest.model !== model)
      throw new Error(`resume: this run used ${manifest.model}, not ${model}`);
    manifest.resumes.push({ at: new Date().toISOString(), head: gitState(REPO).head });
  } else {
    const selected = selectCases(cases, opts);
    if (selected.length === 0) throw new Error('no cases match the filters');
    manifest = buildManifest(opts, selected, client.BASE);
  }

  const release = acquireLock(path.resolve(opts.ledger));
  try {
    if (opts.throwawayUser) {
      await withEvalUser(client, {}, (session) =>
        runWithUser(client, opts, outDir, manifest, cases, session.id),
      );
    } else {
      const user = await client.login();
      await runWithUser(client, opts, outDir, manifest, cases, user.id);
    }
  } finally {
    release();
  }
  console.log(`done. ${path.join(outDir, 'summary.md')}`);
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
