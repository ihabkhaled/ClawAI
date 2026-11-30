#!/usr/bin/env node
// Highlight Studio corpus run (owner requirement R12, 2026-11-29). For every entry of
// scripts/qa/highlight-corpus.json: probe the link, ask for an estimate, create a job (the picked
// models, the entry's output language, aspect and clip count), follow the job's event stream with
// bounded waits, then check every READY clip: download each rendition through a media token, read
// its length and frame size with ffprobe, and check the title, description, tags and output
// language. Ends with a PASS/FAIL table and a JSON report. Local dev stack only. It never asks for
// a YouTube upload, approves exactly the estimate's high value and stops at a total spend cap.
//
//   NODE_EXTRA_CA_CERTS=certs/rootCA.pem node --env-file=.env scripts/qa/live-highlight-studio.mjs \
//     [--only=HS01,HS07] [--probe-only] [--corpus=scripts/qa/highlight-corpus.json]
//
//   HIGHLIGHT_QA_MAX_USD       total spend cap of the run in USD (default 30)
//   HIGHLIGHT_QA_MODELS        3 to 5 picks as provider:model, comma-separated; the first one leads.
//                              Default: three Gemini picks under their catalog keys (models/<name>); when
//                              every pick is refused, the estimate is asked once more with the bare names
//   HIGHLIGHT_QA_CLIP_COUNT    one clip count for every entry (default: each entry's own)
//   HIGHLIGHT_QA_FFPROBE       a host ffprobe binary; default: the live-service image's ffprobe in a
//                              container with no network and the clip folder mounted read-only
//   HIGHLIGHT_QA_JOB_TIMEOUT_MINUTES  wait per job (default: 3 x the source length, at least 45)
//   HIGHLIGHT_QA_KEEP_CLIPS=1  keep the downloaded clips; HIGHLIGHT_QA_DELETE_JOBS=1 deletes each job
//   HIGHLIGHT_QA_REPORT        where the JSON report goes (default: the OS temp folder)
// Credentials: HIGHLIGHT_QA_EMAIL/HIGHLIGHT_QA_PASSWORD, else ADMIN_EMAIL/ADMIN_PASSWORD (never
// printed). Ctrl-C once cancels the running job and ends the run with the table (exit 130), twice
// leaves at once. How to run and read it: docs/09-testing/highlight-studio-test-corpus.md.
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { clearTimeout, setTimeout } from 'node:timers';
import { setTimeout as sleep } from 'node:timers/promises';
import { URL } from 'node:url';
import { TextDecoder, promisify } from 'node:util';

const { AbortController, AbortSignal, fetch } = globalThis;
const execFileAsync = promisify(execFile);

// No trailing slashes. A loop, not a regular expression: nothing here can run slowly on a long input.
function trimSlashes(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}
const BASE = trimSlashes(process.env.HIGHLIGHT_QA_BASE ?? 'https://claw.local/api/v1');
const LOCAL_HOSTS = new Set(['claw.local', 'localhost', '127.0.0.1', '[::1]']);
const EMAIL = process.env.HIGHLIGHT_QA_EMAIL ?? process.env.ADMIN_EMAIL;
const PASSWORD = process.env.HIGHLIGHT_QA_PASSWORD ?? process.env.ADMIN_PASSWORD;
const MAX_MICRO_USD = Math.round(Number(process.env.HIGHLIGHT_QA_MAX_USD ?? 30) * 1_000_000);
// The connector catalog stores every Gemini model under `models/<name>` (checked 2026-11-29).
const MODELS_SPEC =
  process.env.HIGHLIGHT_QA_MODELS ??
  'GEMINI:models/gemini-3.8-flash,GEMINI:models/gemini-3.5-flash-lite,GEMINI:models/gemini-3.1-flash-lite';
const CLIP_COUNT_OVERRIDE = Number(process.env.HIGHLIGHT_QA_CLIP_COUNT ?? 0) || null;
const JOB_TIMEOUT_MINUTES = Number(process.env.HIGHLIGHT_QA_JOB_TIMEOUT_MINUTES ?? 0) || null;
const FFPROBE = process.env.HIGHLIGHT_QA_FFPROBE ?? null;
const FFPROBE_IMAGE = process.env.HIGHLIGHT_QA_FFPROBE_IMAGE ?? null;
const LIVE_CONTAINER = process.env.HIGHLIGHT_QA_LIVE_CONTAINER ?? 'claw-live-service';
const KEEP_CLIPS = process.env.HIGHLIGHT_QA_KEEP_CLIPS === '1';
const DELETE_JOBS = process.env.HIGHLIGHT_QA_DELETE_JOBS === '1';
const MIN_READY_SHARE = Number(process.env.HIGHLIGHT_QA_MIN_READY_SHARE ?? 0.5);

const ARGS = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/u, '').split('=');
    return [key, rest.join('=') || 'true'];
  }),
);
const CORPUS = ARGS.get('corpus') ?? 'scripts/qa/highlight-corpus.json';
const ONLY = ARGS.has('only') ? new Set(ARGS.get('only').split(',').filter(Boolean)) : null;
const PROBE_ONLY = ARGS.has('probe-only');

// A 502 or a refused connection (another agent restarting a container): wait, at most 3 times.
const RETRIES = 3;
const RETRY_WAIT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 150_000; // a probe runs yt-dlp
const STREAM_IDLE_MS = 60_000; // the server sends a heartbeat every 15 s
const STREAM_GAP_LIMIT_MS = 30_000; // design A10: no heartbeat gap above 30 s
const MAX_STREAM_RECONNECTS = 6;
const MAX_POLL_MISSES = 20; // polls in a row that got no answer: the stack is gone, stop waiting
const POLL_MS = 15_000;
const PROGRESS_LOG_MS = 60_000;
const CANCEL_WAIT_MS = 120_000;
const MIN_JOB_MINUTES = 45;
const MAX_JOB_MINUTES = 24 * 60;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const MAX_CLIP_BYTES = 1024 * 1024 * 1024;
const FFPROBE_TIMEOUT_MS = 90_000;
const PROBE_PARALLEL = 2;
const LENGTH_TOLERANCE_SECONDS = 0.2; // design A2: output length within 0.2 s of the render spec
const RANGE_TOLERANCE_MS = 1_000;
const ASPECT_TOLERANCE = 0.03;
const MAX_OVERLAP_SHARE = 0.3;
const TITLE_MAX_CHARS = 100;
const DESCRIPTION_MAX_BYTES = 5000;
const TAGS_MAX_CHARS = 500;
const TOKEN_RENEW_MARGIN_MS = 90_000;
const TERMINAL = new Set(['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'CANCELLED']);
const PAUSED = 'PAUSED_CREDITS';
const COMPLETED = new Set(['COMPLETED', 'COMPLETED_PARTIAL']);
// Refusals that will refuse every later job too: the run stops starting new ones.
const RUN_STOPPERS = new Set([
  'HIGHLIGHT_FEATURE_DISABLED',
  'HIGHLIGHT_PLAN_NOT_ALLOWED',
  'HIGHLIGHT_POLICY_UNAVAILABLE',
  'HIGHLIGHT_DAILY_JOB_LIMIT',
  'HIGHLIGHT_MONTHLY_JOB_LIMIT',
  'HIGHLIGHT_CONCURRENCY_LIMIT',
  'HIGHLIGHT_CAPACITY',
  'HIGHLIGHT_STORAGE_LIMIT',
  'HIGHLIGHT_DISK_UNAVAILABLE',
  'HIGHLIGHT_INSUFFICIENT_CREDIT',
]);
// A pick refused with one of these may only be written in the other key form (models/<name> or bare).
const MODEL_FORM_REFUSALS = new Set([
  'HIGHLIGHT_MODEL_NOT_ALLOWED',
  'HIGHLIGHT_MODELS_INVALID',
  'HIGHLIGHT_MODEL_NOT_PRICED',
]);
const CATALOG_KEY_PREFIX = 'models/';
// Owner requirement R12, as the QA design states it: at least 14 videos on at least 10 platforms
// finish, among them one of 2 hours or more, an Arabic one and at least 5 spoken languages.
const R12_MIN_VIDEOS = 14;
const R12_MIN_PLATFORMS = 10;
const R12_MIN_SPOKEN_LANGUAGES = 5;
const R12_LONG_SECONDS = 2 * 3600;
const ASPECT_RATIOS = { PORTRAIT: 9 / 16, LANDSCAPE: 16 / 9 };
const RENDITIONS_FOR = {
  PORTRAIT: ['PORTRAIT'],
  LANDSCAPE: ['LANDSCAPE'],
  BOTH: ['PORTRAIT', 'LANDSCAPE'],
};
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const MEDIA_PATH = /^\/api\/v1\/highlights\/media\/([A-Za-z0-9._~-]{16,4096})$/u;

// Output-language plausibility. Script languages: share of letters in the script. Arabic and
// Persian share a script and differ in a few letters. Latin languages: common function words.
const LETTER = /\p{L}/gu;
const SCRIPT_OF = {
  ar: /\p{Script=Arabic}/gu,
  fa: /\p{Script=Arabic}/gu,
  hi: /\p{Script=Devanagari}/gu,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu,
  zh: /\p{Script=Han}/gu,
  ru: /\p{Script=Cyrillic}/gu,
  th: /\p{Script=Thai}/gu,
};
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HAN = /\p{Script=Han}/gu;
const PERSIAN_ONLY = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC]/gu;
const ARABIC_ONLY = /[\u0629\u064A\u0643]/gu;
const LATIN = /\p{Script=Latin}/gu;
const WORD = /\p{L}+/gu;
const MIN_SCRIPT_SHARE = 0.6;
const MIN_LETTERS_TO_JUDGE = 8;
const MIN_WORDS_TO_JUDGE = 12;
const LATIN_STOPWORDS = {
  en: new Set('the and of to in is with for on this that from as at it are an his her'.split(' ')),
  de: new Set('der die das und ist mit ein eine nicht auf für von den dem zu im sich'.split(' ')),
  es: new Set('el los las y del que un una con por para es se su como más al'.split(' ')),
  fr: new Set('le les et des du un une est avec pour dans sur qui au aux ce pas'.split(' ')),
  it: new Set('il gli e di della che un una con per è nel del sono non alla'.split(' ')),
  pt: new Set('o os e do da dos das que um uma com para em não é no na'.split(' ')),
};

class Outcome extends Error {
  constructor(verdict, message) {
    super(message);
    this.verdict = verdict;
  }
}

const session = { access: null, refresh: null, expiresAt: 0 };
const run = {
  id: `${new Date().toISOString().replace(/\D/gu, '').slice(0, 14)}-${randomBytes(3).toString('hex')}`,
  spentMicroUsd: 0,
  activeJobId: null,
  stopReason: null,
  interrupted: false,
  interruptedAt: 0,
  modelFormTried: false,
  models: [],
  config: null,
  dir: null,
  image: null,
  results: [],
};

const usd = (micro) => `$${(Number(micro ?? 0) / 1_000_000).toFixed(2)}`;
const pad2 = (value) => String(value).padStart(2, '0');
const count = (text, pattern) => (String(text).match(pattern) ?? []).length;
const parseJson = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};
// Model and web text is untrusted: no control character reaches the terminal.
const plain = (value, max = 90) =>
  String(value ?? '')
    .replace(/\p{Cc}+/gu, ' ')
    .slice(0, max);

function clock(seconds) {
  const total = Math.round(Number(seconds) || 0);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = `${pad2(total % 60)}`;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${rest}` : `${minutes}:${rest}`;
}

function assertLocalStack() {
  let host = null;
  try {
    host = new URL(BASE).hostname;
  } catch {
    host = null;
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Outcome(
      'STOP',
      `local dev stack only: ${BASE} is not ${[...LOCAL_HOSTS].join(', ')}`,
    );
  }
}

function errorCode(status, text) {
  return /HIGHLIGHT_[A-Z_]+/u.exec(text)?.[0] ?? (status >= 400 ? `HTTP_${status}` : null);
}

const isHighlightCode = (code) => String(code ?? '').startsWith('HIGHLIGHT_');

function isConnectionError(error) {
  const code = error?.cause?.code ?? error?.code;
  return ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'EAI_AGAIN'].includes(code);
}

async function request(method, route, { body, headers = {}, auth = true } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await fetch(`${BASE}${route}`, {
        method,
        headers: {
          ...(auth ? { Authorization: `Bearer ${await bearer()}` } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      // A session ended mid-run (an auth-service restart): log in again, once.
      if (res.status === 401 && auth && attempt === 0) {
        await res.body?.cancel();
        session.expiresAt = 0;
        session.refresh = null;
        continue;
      }
      const text = await res.text();
      const code = errorCode(res.status, text);
      // A 502 or 503 is a restarting container and a bare 429 is a route throttle (probes: 6 a
      // minute), unless the body carries a Highlight refusal (HIGHLIGHT_DISK_UNAVAILABLE, a plan
      // limit): that answer is the result, not a retry.
      if (
        (res.status === 429 || res.status === 502 || res.status === 503) &&
        attempt < RETRIES &&
        !isHighlightCode(code)
      ) {
        console.log(`      ${method} ${route}: HTTP ${res.status}, retrying in 60 s`);
        await sleep(RETRY_WAIT_MS);
        continue;
      }
      return { status: res.status, data: parseJson(text), code };
    } catch (error) {
      if (attempt >= RETRIES || !isConnectionError(error)) throw error;
      console.log(`      ${method} ${route}: connection refused, retrying in 60 s`);
      await sleep(RETRY_WAIT_MS);
    }
  }
}

function keepTokens(tokens) {
  session.access = tokens.accessToken;
  session.refresh = tokens.refreshToken ?? null;
  session.expiresAt = Date.now() + Number(tokens.expiresIn ?? 900) * 1000;
}

async function logIn() {
  const res = await request('POST', '/auth/login', {
    auth: false,
    body: { email: EMAIL, password: PASSWORD },
  });
  if (!res.data?.tokens?.accessToken) {
    throw new Outcome('STOP', `login failed: HTTP ${res.status} ${res.code ?? ''}`);
  }
  keepTokens(res.data.tokens);
}

// Access tokens live 15 minutes and a run lasts hours: renew ahead of expiry, else log in again.
async function bearer() {
  if (session.access && Date.now() < session.expiresAt - TOKEN_RENEW_MARGIN_MS) {
    return session.access;
  }
  if (session.refresh) {
    const res = await request('POST', '/auth/refresh', {
      auth: false,
      body: { refreshToken: session.refresh },
    });
    if (res.data?.tokens?.accessToken) {
      keepTokens(res.data.tokens);
      return session.access;
    }
  }
  await logIn();
  return session.access;
}

async function loadCorpus(file) {
  const corpus = parseJson(await readFile(file, 'utf8'));
  const entries = Array.isArray(corpus?.entries) ? corpus.entries : [];
  for (const entry of entries) {
    if (!ID_PATTERN.test(String(entry.id))) throw new Outcome('STOP', `corpus: bad id ${entry.id}`);
    if (!String(entry.url).startsWith('https://')) {
      throw new Outcome('STOP', `corpus ${entry.id}: the url must be https`);
    }
    if (!RENDITIONS_FOR[entry.job?.aspect]) {
      throw new Outcome(
        'STOP',
        `corpus ${entry.id}: job.aspect must be PORTRAIT, LANDSCAPE or BOTH`,
      );
    }
  }
  const unknown = [...(ONLY ?? [])].filter((id) => !entries.some((entry) => entry.id === id));
  if (unknown.length > 0)
    console.log(`warning: --only names unknown entries ${unknown.join(', ')}`);
  return entries.filter((entry) => !ONLY || ONLY.has(entry.id));
}

async function readConfig() {
  const res = await request('GET', '/highlights/config');
  if (res.status === 404) throw new Outcome('STOP', 'Highlight Studio is not deployed here');
  if (res.status >= 300) throw new Outcome('STOP', `GET /highlights/config: ${res.code}`);
  const config = res.data ?? {};
  if (!PROBE_ONLY && config.featureAvailable !== true) {
    throw new Outcome('STOP', `Highlight Studio is switched off here (${config.refusal ?? 'off'})`);
  }
  if (!PROBE_ONLY && config.planAllowed !== true) {
    throw new Outcome('STOP', `this account's plan may not create jobs (${config.refusal})`);
  }
  if (config.featureAvailable !== true || config.planAllowed !== true) {
    console.log(`warning: jobs could not start here (${config.refusal ?? 'feature off'})`);
  }
  return config;
}

function parseModels(spec, limits) {
  const models = spec
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const at = item.indexOf(':');
      return at > 0 ? { provider: item.slice(0, at), model: item.slice(at + 1) } : {};
    });
  const min = limits?.minModels ?? 3;
  const max = limits?.maxModels ?? 5;
  const distinct = new Set(models.map((pick) => `${pick.provider}:${pick.model}`));
  const valid = models.every((pick) => pick.provider && pick.model);
  if (!valid || distinct.size !== models.length || models.length < min || models.length > max) {
    throw new Outcome(
      'STOP',
      `HIGHLIGHT_QA_MODELS needs ${min} to ${max} distinct provider:model picks`,
    );
  }
  return models;
}

// The entry's settings, kept inside what the policy offers. CORE plus at most two more packs.
function buildSettings(entry, config) {
  const notes = [];
  const limits = config.limits ?? {};
  const packOf = new Map();
  for (const pack of config.categoryPacks ?? []) {
    for (const category of pack.categories ?? []) packOf.set(category, pack.pack);
  }
  const asked = entry.job.categories ?? [];
  let categories = asked.filter((category) => packOf.has(category));
  if (categories.length < asked.length) notes.push('some categories are not offered');
  const extraPacks = [...new Set(categories.map((category) => packOf.get(category)))].filter(
    (pack) => pack !== 'CORE',
  );
  if (extraPacks.length > 2) {
    const kept = new Set(['CORE', ...extraPacks.slice(0, 2)]);
    categories = categories.filter((category) => kept.has(packOf.get(category)));
    notes.push('categories cut to two packs');
  }
  if (categories.length === 0) {
    const core = config.categoryPacks?.find((pack) => pack.pack === 'CORE')?.categories ?? [];
    categories = core.slice(0, 3);
    notes.push('categories fell back to CORE');
  }
  const outputLanguage = entry.job.outputLanguage;
  if (!(config.languages ?? []).includes(outputLanguage)) {
    throw new Outcome('BLOCKED', `output language ${outputLanguage} is not offered`);
  }
  let clipCount = CLIP_COUNT_OVERRIDE ?? entry.job.clipCount ?? 5;
  if (limits.maxClips && clipCount > limits.maxClips) {
    notes.push(`clip count ${clipCount} cut to the plan's ${limits.maxClips}`);
    clipCount = limits.maxClips;
  }
  const settings = {
    outputLanguage,
    aspect: entry.job.aspect,
    clipCount,
    clipMinMs: entry.job.clipMinMs ?? limits.defaultClipMinMs ?? 20_000,
    clipMaxMs: entry.job.clipMaxMs ?? limits.defaultClipMaxMs ?? 60_000,
    categories,
  };
  if (entry.job.userNote) settings.userNote = entry.job.userNote;
  return { settings, notes };
}

async function probeSource(entry, result) {
  const res = await request('POST', '/highlights/sources/probe', { body: { url: entry.url } });
  if (res.status >= 300 || !res.data?.probeToken) {
    throw new Outcome('BLOCKED', `probe refused: ${res.code ?? `HTTP ${res.status}`}`);
  }
  const probe = res.data;
  result.platform = probe.platform ?? result.platform;
  result.seconds = Math.round(Number(probe.durationMs ?? 0) / 1000);
  if (entry.platform && probe.platform !== entry.platform) {
    result.notes.push(`platform ${probe.platform}, corpus says ${entry.platform}`);
  }
  const expected = Number(entry.durationSeconds ?? 0);
  if (expected > 0 && Math.abs(result.seconds - expected) > Math.max(5, expected * 0.05)) {
    result.notes.push(`length ${clock(result.seconds)}, corpus says ${clock(expected)}`);
  }
  return probe;
}

// The same Gemini pick as `models/<name>` (the catalog's key) or as the bare name; other providers
// have one form only.
function otherForm(pick) {
  if (pick.provider !== 'GEMINI') return null;
  const prefixed = pick.model.startsWith(CATALOG_KEY_PREFIX);
  const model = prefixed
    ? pick.model.slice(CATALOG_KEY_PREFIX.length)
    : `${CATALOG_KEY_PREFIX}${pick.model}`;
  return { ...pick, model };
}

function modelFormRefused(res) {
  if (res.status >= 300) return MODEL_FORM_REFUSALS.has(res.code);
  const picks = res.data?.models ?? [];
  return picks.length > 0 && picks.every((pick) => MODEL_FORM_REFUSALS.has(pick.refusal));
}

// An estimate costs nothing, so a pick that is refused in one key form is asked once in the other
// and the run keeps the form that works.
async function askEstimate(probe, settings) {
  const ask = (models) =>
    request('POST', '/highlights/estimates', {
      body: { probeToken: probe.probeToken, settings, models },
    });
  const res = await ask(run.models);
  if (run.modelFormTried || !modelFormRefused(res)) return res;
  run.modelFormTried = true;
  const swapped = run.models.map(otherForm);
  if (!swapped.every(Boolean)) return res;
  const again = await ask(swapped);
  if (modelFormRefused(again)) return res;
  console.log(`      the picks are accepted as ${swapped.map((pick) => pick.model).join(', ')}`);
  run.models = swapped;
  return again;
}

async function estimateJob(probe, settings, result) {
  const res = await askEstimate(probe, settings);
  if (res.status >= 300 || !res.data) throw new Outcome('FAIL', `estimate refused: ${res.code}`);
  const estimate = res.data;
  const refused = (estimate.models ?? []).filter((pick) => pick.refusal);
  if (refused.length > 0) {
    const list = refused.map((pick) => `${pick.model} ${pick.refusal}`).join(', ');
    throw new Outcome('FAIL', `model refused: ${list}`);
  }
  const low = Number(estimate.lowMicroUsd);
  const high = Number(estimate.highMicroUsd);
  result.estimate = { lowMicroUsd: low, highMicroUsd: high, policyVersion: estimate.policyVersion };
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low < 0 || high < low) {
    throw new Outcome('FAIL', 'the estimate is not an integer micro-USD range');
  }
  if (high > Number(estimate.maxApprovedMaxMicroUsd)) {
    throw new Outcome('SKIPPED', `estimate ${usd(high)} is above the policy's approval maximum`);
  }
  const left = MAX_MICRO_USD - run.spentMicroUsd;
  if (!PROBE_ONLY && high > left) {
    throw new Outcome('SKIPPED', `estimate ${usd(high)} is above the ${usd(left)} left of the cap`);
  }
  return estimate;
}

// A create that timed out may still have made the job (and started the spend): ask once more with
// the same Idempotency-Key, which returns that job instead of making a second one.
async function postJob(entry, body) {
  const headers = { 'Idempotency-Key': `hl-qa-${run.id}-${entry.id}` };
  try {
    return await request('POST', '/highlights/jobs', { headers, body });
  } catch (error) {
    console.log(`      create got no answer (${plain(error.message, 60)}), asking again`);
    try {
      return await request('POST', '/highlights/jobs', { headers, body });
    } catch (second) {
      throw new Outcome(
        'FAIL',
        `create got no answer twice (${plain(second.message, 60)}): a job may exist, check the job list`,
      );
    }
  }
}

async function createJob(entry, probe, settings, estimate) {
  const res = await postJob(entry, {
    probeToken: probe.probeToken,
    settings,
    models: run.models,
    publish: { visibility: 'PRIVATE', autoUpload: false },
    approvedMaxMicroUsd: Number(estimate.highMicroUsd),
    policyVersion: estimate.policyVersion,
  });
  if (res.status >= 300) {
    if (RUN_STOPPERS.has(res.code)) run.stopReason = res.code;
    throw new Outcome(
      RUN_STOPPERS.has(res.code) ? 'BLOCKED' : 'FAIL',
      `create refused: ${res.code}`,
    );
  }
  const jobId = res.data?.id ?? res.data?.job?.id;
  if (!ID_PATTERN.test(String(jobId))) throw new Outcome('FAIL', 'create answered no job id');
  return jobId;
}

// Progress must never go down inside one source. A database read (the snapshot frame, a poll) and a
// stream event can arrive in either order and the contract says a snapshot replaces the state, so
// each source is compared only with its own last value.
function setPercent(state, value, source) {
  const percent = Number(value);
  if (!Number.isFinite(percent)) return;
  if (percent < state.floors[source]) {
    state.progressDrops += 1;
    return;
  }
  state.floors[source] = percent;
  state.percent = Math.max(state.floors.stream, state.floors.database);
}

function applyJob(job, state) {
  if (!job || typeof job !== 'object') return;
  state.status = job.status ?? state.status;
  setPercent(state, job.progressPercent, 'database');
  state.stage = job.currentStage ?? state.stage;
  state.chargedMicroUsd = Number(job.chargedMicroUsd ?? state.chargedMicroUsd);
  state.approvedMaxMicroUsd = Number(job.approvedMaxMicroUsd ?? state.approvedMaxMicroUsd);
  state.failureCode = job.failureCode ?? state.failureCode;
  state.pauseReason = job.pauseReason ?? state.pauseReason;
}

function logProgress(state, label, force = false) {
  const key = `${state.status}|${state.stage}`;
  if (!force && key === state.loggedKey && Date.now() - state.loggedAt < PROGRESS_LOG_MS) return;
  state.loggedKey = key;
  state.loggedAt = Date.now();
  const units = state.units ? ` ${state.units}` : '';
  console.log(
    `      ${label} ${state.status ?? '?'} ${state.percent}% ${state.stage ?? ''}${units}, charged ${usd(state.chargedMicroUsd)}`,
  );
}

// One SSE frame: `id:`, `event:` and `data:` lines; a line starting with `:` is a heartbeat. The
// data is the envelope `{id, seq, jobId, type, at, data}`; a bare payload takes its `event:` name.
function applyFrame(frame, state, label) {
  const data = [];
  let name = null;
  for (const line of frame.split('\n')) {
    if (line.startsWith(':')) continue;
    const at = line.indexOf(':');
    const field = at === -1 ? line : line.slice(0, at);
    const value = at === -1 ? '' : line.slice(at + 1).replace(/^ /u, '');
    if (field === 'id') state.lastEventId = value;
    if (field === 'event') name = value;
    if (field === 'data') data.push(value);
  }
  let event = parseJson(data.join('\n'));
  if (event && typeof event.type !== 'string' && name) event = { type: name, data: event };
  if (!event || typeof event.type !== 'string') return;
  state.frames += 1;
  state.firstType ??= event.type;
  const seq = Number(event.seq);
  if (event.type === 'job.snapshot') {
    applyJob(event.data?.job, state);
    if (Number.isFinite(seq)) state.seq = seq;
  } else {
    if (Number.isFinite(seq) && seq <= state.seq) return;
    if (Number.isFinite(seq)) state.seq = seq;
  }
  const payload = event.data ?? {};
  if (event.type === 'job.status') {
    state.status = payload.status ?? state.status;
    setPercent(state, payload.progressPercent, 'stream');
    state.failureCode = payload.failureCode ?? state.failureCode;
    state.pauseReason = payload.pauseReason ?? state.pauseReason;
  } else if (event.type === 'stage.progress') {
    setPercent(state, payload.progressPercent, 'stream');
    state.stage = payload.stage ?? state.stage;
    state.units = `${payload.unitsDone}/${payload.unitsTotal}`;
  } else if (event.type === 'billing.updated') {
    state.chargedMicroUsd = Number(payload.chargedMicroUsd ?? state.chargedMicroUsd);
    state.approvedMaxMicroUsd = Number(payload.approvedMaxMicroUsd ?? state.approvedMaxMicroUsd);
  } else if (event.type === 'clip.updated') {
    state.clipEvents += 1;
  }
  if (state.chargedMicroUsd > state.approvedMaxMicroUsd) state.overCap = true;
  logProgress(state, label);
}

const isSettled = (state) => TERMINAL.has(state.status) || state.status === PAUSED;

// Reads the job stream until the job settles, the stream goes quiet, closes or the deadline.
async function readStream(jobId, state, deadlineAt, label) {
  const controller = new AbortController();
  let idle = null;
  const arm = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(), STREAM_IDLE_MS);
  };
  arm();
  try {
    const res = await fetch(`${BASE}/highlights/jobs/${jobId}/stream`, {
      headers: {
        Authorization: `Bearer ${await bearer()}`,
        Accept: 'text/event-stream',
        ...(state.lastEventId ? { 'Last-Event-ID': state.lastEventId } : {}),
      },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      return `http-${res.status}`;
    }
    state.streamOpened += 1;
    const decoder = new TextDecoder();
    let buffer = '';
    let polledAt = Date.now();
    let heardAt = Date.now();
    for await (const chunk of res.body) {
      arm();
      state.maxGapMs = Math.max(state.maxGapMs, Date.now() - heardAt);
      heardAt = Date.now();
      buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/gu, '\n');
      let end = buffer.indexOf('\n\n');
      while (end >= 0) {
        applyFrame(buffer.slice(0, end), state, label);
        buffer = buffer.slice(end + 2);
        end = buffer.indexOf('\n\n');
      }
      // Heartbeats keep the stream open: a periodic read still catches a missed final frame. The
      // poll does not read the stream meanwhile, so it is left out of the heartbeat gap.
      if (Date.now() - polledAt >= PROGRESS_LOG_MS) {
        await pollOnce(jobId, state);
        polledAt = Date.now();
        heardAt = Date.now();
      }
      if (isSettled(state) || Date.now() >= deadlineAt) {
        controller.abort();
        return 'done';
      }
    }
    return 'closed';
  } catch (error) {
    return controller.signal.aborted ? 'idle' : `error-${plain(error.message, 60)}`;
  } finally {
    clearTimeout(idle);
  }
}

// A read that gets no answer (a timeout, a stack that is restarting) is counted, not thrown: it must
// not cancel a paid job that may be fine. MAX_POLL_MISSES in a row ends the wait.
async function pollOnce(jobId, state) {
  try {
    const res = await request('GET', `/highlights/jobs/${jobId}`);
    if (res.status < 300) applyJob(res.data, state);
    state.pollMisses = res.status < 500 ? 0 : state.pollMisses + 1;
    return res.status;
  } catch {
    state.pollMisses += 1;
    return 0;
  }
}

async function followJob(jobId, deadlineAt, label) {
  const state = {
    status: null,
    percent: 0,
    stage: null,
    units: null,
    seq: -1,
    lastEventId: null,
    chargedMicroUsd: 0,
    approvedMaxMicroUsd: Number.MAX_SAFE_INTEGER,
    failureCode: null,
    pauseReason: null,
    progressDrops: 0,
    overCap: false,
    frames: 0,
    firstType: null,
    clipEvents: 0,
    streamOpened: 0,
    reconnects: 0,
    loggedKey: null,
    loggedAt: 0,
    timedOut: false,
    lostContact: false,
    pollMisses: 0,
    maxGapMs: 0,
    floors: { stream: 0, database: 0 },
  };
  while (!isSettled(state)) {
    if (Date.now() >= deadlineAt) {
      state.timedOut = true;
      break;
    }
    if (state.pollMisses >= MAX_POLL_MISSES) {
      state.lostContact = true;
      break;
    }
    // Ctrl-C: the job was told to cancel; give it the cancel wait, then leave.
    if (run.interrupted && Date.now() - run.interruptedAt > CANCEL_WAIT_MS) break;
    if (state.reconnects <= MAX_STREAM_RECONNECTS) {
      const outcome = await readStream(jobId, state, deadlineAt, label);
      // A route that is not there will not appear on a retry: poll instead.
      if (outcome === 'http-404' || outcome === 'http-405')
        state.reconnects = MAX_STREAM_RECONNECTS;
      state.reconnects += 1;
    } else {
      await sleep(POLL_MS);
    }
    await pollOnce(jobId, state);
    logProgress(state, label);
  }
  logProgress(state, label, true);
  return state;
}

async function cancelJob(jobId, state) {
  await request('POST', `/highlights/jobs/${jobId}/cancel`, { body: {} }).catch(() => null);
  const until = Date.now() + CANCEL_WAIT_MS;
  while (Date.now() < until && !TERMINAL.has(state.status)) {
    await sleep(5_000);
    await pollOnce(jobId, state);
  }
}

// The media path comes from the server: only a same-origin media path with a plain token is used.
function mediaTokenOf(url) {
  let parsed = null;
  try {
    parsed = new URL(String(url), new URL(BASE).origin);
  } catch {
    return null;
  }
  if (parsed.origin !== new URL(BASE).origin) return null;
  return MEDIA_PATH.exec(parsed.pathname)?.[1] ?? null;
}

function byteCap(limit, counter) {
  return new Transform({
    transform(chunk, _encoding, done) {
      counter.bytes += chunk.length;
      done(counter.bytes > limit ? new Error(`larger than ${limit} bytes`) : null, chunk);
    },
  });
}

async function downloadRendition(clipId, aspect, file, checkRange) {
  const problems = [];
  const minted = await request('POST', `/highlights/clips/${clipId}/media-tokens`, {
    body: { kind: 'VIDEO', aspect, disposition: 'ATTACHMENT' },
  });
  const token = mediaTokenOf(minted.data?.url);
  if (minted.status >= 300 || !token) {
    return { ok: false, problems: [`media token refused: ${minted.code ?? 'not a media path'}`] };
  }
  // Public route: the token is the only credential, so no bearer is sent.
  const mediaUrl = `${BASE}/highlights/media/${token}`;
  const res = await fetch(mediaUrl, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    return { ok: false, problems: [`media download HTTP ${res.status}`] };
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('video/')) problems.push(`media type ${plain(type, 40)}`);
  if (!/no-store/iu.test(res.headers.get('cache-control') ?? ''))
    problems.push('media not no-store');
  if (!/attachment/iu.test(res.headers.get('content-disposition') ?? '')) {
    problems.push('media not sent as an attachment');
  }
  const counter = { bytes: 0 };
  await pipeline(
    Readable.fromWeb(res.body),
    byteCap(MAX_CLIP_BYTES, counter),
    createWriteStream(file),
  );
  if (checkRange) {
    const part = await fetch(mediaUrl, {
      headers: { Range: 'bytes=0-99' },
      signal: AbortSignal.timeout(60_000),
    });
    const bytes = Buffer.from(await part.arrayBuffer()).length;
    if (part.status !== 206 || bytes !== 100) {
      problems.push(`range request answered HTTP ${part.status} with ${bytes} bytes`);
    }
  }
  return { ok: true, bytes: counter.bytes, problems };
}

async function verifierImage() {
  if (FFPROBE_IMAGE) return FFPROBE_IMAGE;
  run.image ??= (
    await execFileAsync('docker', ['inspect', '--format', '{{.Config.Image}}', LIVE_CONTAINER], {
      timeout: 30_000,
      windowsHide: true,
    })
  ).stdout.trim();
  return run.image;
}

// Downloaded media is untrusted: ffprobe reads it in a container with no network, read-only.
async function ffprobe(dir, name) {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams'];
  const options = { timeout: FFPROBE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, windowsHide: true };
  if (FFPROBE) {
    return parseJson(
      (await execFileAsync(FFPROBE, [...args, path.join(dir, name)], options)).stdout,
    );
  }
  const docker = [
    'run',
    '--rm',
    '--network',
    'none',
    '--cpus',
    '1',
    '--memory',
    '512m',
    '--read-only',
    '--mount',
    `type=bind,source=${dir},target=/clips,readonly`,
    '--entrypoint',
    'ffprobe',
    await verifierImage(),
    ...args,
    `/clips/${name}`,
  ];
  return parseJson((await execFileAsync('docker', docker, options)).stdout);
}

function videoShape(probe) {
  const video = probe?.streams?.find((stream) => stream.codec_type === 'video');
  if (!video) return null;
  let width = Number(video.width);
  let height = Number(video.height);
  const rotation = video.side_data_list?.find((item) => item.rotation !== undefined)?.rotation;
  if (Math.abs(Number(rotation ?? video.tags?.rotate ?? 0)) % 180 === 90) {
    [width, height] = [height, width];
  }
  const [sarWidth, sarHeight] = String(video.sample_aspect_ratio ?? '1:1')
    .split(':')
    .map(Number);
  const sar = sarWidth > 0 && sarHeight > 0 ? sarWidth / sarHeight : 1;
  return {
    width,
    height,
    ratio: (width * sar) / height,
    codec: video.codec_name,
    audio: probe.streams.some((stream) => stream.codec_type === 'audio'),
    seconds: Number(probe.format?.duration ?? video.duration),
  };
}

async function checkRendition(clip, rendition, dir, name, checkRange) {
  const problems = [];
  const file = path.join(dir, name);
  try {
    const download = await downloadRendition(clip.id, rendition.aspect, file, checkRange);
    problems.push(...download.problems);
    if (!download.ok) return { summary: `${rendition.aspect} not downloaded`, problems };
    if (rendition.sizeBytes && Number(rendition.sizeBytes) !== download.bytes) {
      problems.push(`${download.bytes} bytes, rendition says ${rendition.sizeBytes}`);
    }
    const shape = videoShape(await ffprobe(dir, name));
    if (!shape)
      return {
        summary: `${rendition.aspect} has no video`,
        problems: [...problems, 'no video stream'],
      };
    const wanted = ASPECT_RATIOS[rendition.aspect];
    if (Math.abs(shape.ratio - wanted) / wanted > ASPECT_TOLERANCE) {
      problems.push(`${rendition.aspect} is ${shape.width}x${shape.height}`);
    }
    const expected = (clip.endMs - clip.startMs) / 1000;
    if (!(Math.abs(shape.seconds - expected) <= LENGTH_TOLERANCE_SECONDS)) {
      problems.push(
        `${rendition.aspect} lasts ${shape.seconds.toFixed(1)} s, range ${expected.toFixed(1)} s`,
      );
    }
    if (
      rendition.width &&
      rendition.height &&
      (rendition.width !== shape.width || rendition.height !== shape.height)
    ) {
      problems.push(
        `file ${shape.width}x${shape.height}, rendition says ${rendition.width}x${rendition.height}`,
      );
    }
    const summary = `${rendition.aspect[0]} ${shape.width}x${shape.height} ${shape.seconds.toFixed(1)}s ${shape.codec}${shape.audio ? '' : ' (no audio)'}`;
    return { summary, problems };
  } catch (error) {
    return {
      summary: `${rendition.aspect} unchecked`,
      problems: [...problems, plain(error.message, 120)],
    };
  } finally {
    if (!KEEP_CLIPS) await rm(file, { force: true });
  }
}

function scriptProblem(text, locale) {
  const letters = count(text, LETTER);
  const share = count(text, SCRIPT_OF[locale]) / letters;
  if (share < MIN_SCRIPT_SHARE) return `${Math.round(share * 100)}% ${locale} script`;
  if (locale === 'ar' && count(text, PERSIAN_ONLY) > count(text, ARABIC_ONLY))
    return 'reads as Persian';
  if (locale === 'fa' && count(text, PERSIAN_ONLY) <= count(text, ARABIC_ONLY))
    return 'reads as Arabic';
  if (locale === 'ja' && count(text, KANA) === 0) return 'no kana: reads as Chinese';
  if (locale === 'zh' && count(text, KANA) > count(text, HAN) * 0.02)
    return 'kana: reads as Japanese';
  return null;
}

function latinProblem(text, locale) {
  const share = count(text, LATIN) / count(text, LETTER);
  if (share < MIN_SCRIPT_SHARE) return `${Math.round(share * 100)}% Latin letters`;
  const words = String(text).toLowerCase().match(WORD) ?? [];
  if (words.length < MIN_WORDS_TO_JUDGE) return null;
  const scores = Object.entries(LATIN_STOPWORDS).map(([code, list]) => [
    code,
    words.filter((word) => list.has(word)).length,
  ]);
  const own = scores.find(([code]) => code === locale)?.[1] ?? 0;
  const [bestCode, best] = scores.reduce((top, item) => (item[1] > top[1] ? item : top));
  return own >= 2 && own >= best ? null : `reads more like ${bestCode} than ${locale}`;
}

// A plausibility check, not a language detector: it catches a clip written in the wrong language.
function languageProblem(text, locale) {
  if (count(text, LETTER) < MIN_LETTERS_TO_JUDGE) return null;
  const problem = SCRIPT_OF[locale] ? scriptProblem(text, locale) : latinProblem(text, locale);
  return problem && `copy is not plausibly ${locale}: ${problem}`;
}

function copyProblems(clip, settings) {
  const problems = [];
  const title = String(clip.title ?? '').trim();
  const description = String(clip.description ?? '').trim();
  if (!title) problems.push('empty title');
  if ([...title].length > TITLE_MAX_CHARS)
    problems.push(`title has ${[...title].length} characters`);
  if (!description) problems.push('empty description');
  const descriptionBytes = Buffer.byteLength(description, 'utf8');
  if (descriptionBytes > DESCRIPTION_MAX_BYTES)
    problems.push(`description has ${descriptionBytes} bytes`);
  if (typeof clip.tags !== 'string') {
    problems.push('tags are not one string');
  } else if (clip.tags.trim() === '') {
    problems.push('no tags');
  } else {
    if (clip.tags.length > TAGS_MAX_CHARS)
      problems.push(`tags have ${clip.tags.length} characters`);
    if (clip.tags.split(',').some((tag) => tag.trim() === ''))
      problems.push('tags have an empty item');
  }
  if (clip.language !== settings.outputLanguage) {
    problems.push(`language ${clip.language}, asked ${settings.outputLanguage}`);
  }
  const language = languageProblem(`${title}\n${description}`, settings.outputLanguage);
  if (language) problems.push(language);
  return problems;
}

function rangeProblems(clip, settings, sourceMs) {
  const length = clip.endMs - clip.startMs;
  if (
    !Number.isInteger(clip.startMs) ||
    !Number.isInteger(clip.endMs) ||
    clip.startMs < 0 ||
    length <= 0
  ) {
    return ['invalid range'];
  }
  const problems = [];
  const outside =
    length < settings.clipMinMs - RANGE_TOLERANCE_MS ||
    length > settings.clipMaxMs + RANGE_TOLERANCE_MS;
  if (outside) {
    problems.push(
      `${(length / 1000).toFixed(1)} s is outside ${settings.clipMinMs / 1000}-${settings.clipMaxMs / 1000} s`,
    );
  }
  if (sourceMs > 0 && clip.endMs > sourceMs + RANGE_TOLERANCE_MS)
    problems.push('ends after the source');
  return problems;
}

// Clips of one job: no two cover mostly the same moment, and no two carry the same title.
function setProblems(clips) {
  const problems = [];
  const titles = clips.map((clip) =>
    String(clip.title ?? '')
      .trim()
      .toLowerCase(),
  );
  const repeated = titles.filter((title, index) => title && titles.indexOf(title) !== index);
  if (repeated.length > 0) problems.push(`${repeated.length} repeated titles`);
  for (const [index, first] of clips.entries()) {
    for (const second of clips.slice(index + 1)) {
      const shared = Math.min(first.endMs, second.endMs) - Math.max(first.startMs, second.startMs);
      const shorter = Math.min(first.endMs - first.startMs, second.endMs - second.startMs);
      if (shorter > 0 && shared / shorter >= MAX_OVERLAP_SHARE) {
        problems.push(
          `clips ${first.rank} and ${second.rank} overlap ${Math.round((shared / shorter) * 100)}%`,
        );
      }
    }
  }
  return problems;
}

async function verifyClips(jobId, settings, sourceMs, dir, result) {
  const res = await request('GET', `/highlights/jobs/${jobId}/clips`);
  if (res.status >= 300) return [`clips unreadable: ${res.code}`];
  const ready = (res.data?.items ?? []).filter((clip) => clip.status === 'READY');
  result.ready = ready.length;
  const problems = setProblems(ready);
  for (const [index, clip] of ready.entries()) {
    if (!ID_PATTERN.test(String(clip.id))) {
      problems.push(`clip ${clip.rank}: bad id`);
      continue;
    }
    const own = [...copyProblems(clip, settings), ...rangeProblems(clip, settings, sourceMs)];
    const files = [];
    for (const aspect of RENDITIONS_FOR[settings.aspect]) {
      const rendition = clip.renditions?.find(
        (item) => item.aspect === aspect && item.status === 'READY',
      );
      if (!rendition) {
        own.push(`no READY ${aspect} rendition`);
        continue;
      }
      const name = `${pad2(index + 1)}-${aspect.toLowerCase()}.mp4`;
      const checked = await checkRendition(clip, rendition, dir, name, index === 0);
      files.push(checked.summary);
      own.push(...checked.problems);
    }
    result.clips.push({
      rank: clip.rank,
      startMs: clip.startMs,
      endMs: clip.endMs,
      category: clip.category,
      score: clip.score,
      title: plain(clip.title, 100),
      tags: plain(clip.tags, 500),
      language: clip.language,
      files,
      problems: own,
    });
    const mark = own.length === 0 ? 'ok ' : 'BAD';
    console.log(
      `      clip ${clip.rank} ${mark} ${clock(clip.startMs / 1000)}+${((clip.endMs - clip.startMs) / 1000).toFixed(0)}s ${files.join(', ')} "${plain(clip.title, 60)}"`,
    );
    if (own.length > 0) console.log(`           ${plain(own.join('; '), 300)}`);
    problems.push(...own.map((problem) => `clip ${clip.rank}: ${problem}`));
  }
  return problems;
}

function deadlineFor(durationMs) {
  const sourceMinutes = Number(durationMs ?? 0) / 60_000;
  const minutes = JOB_TIMEOUT_MINUTES ?? Math.max(MIN_JOB_MINUTES, Math.ceil(sourceMinutes * 3));
  return Date.now() + Math.min(minutes, MAX_JOB_MINUTES) * 60_000;
}

function jobProblems(detail, state, settings, result) {
  const problems = [];
  if (state.overCap || result.spentMicroUsd > Number(detail.approvedMaxMicroUsd)) {
    problems.push('charged more than approved');
  }
  if (state.progressDrops > 0) problems.push(`progress went down ${state.progressDrops} times`);
  if (state.maxGapMs > STREAM_GAP_LIMIT_MS) {
    problems.push(`the stream was silent for ${Math.round(state.maxGapMs / 1000)} s`);
  }
  if (state.frames > 0 && state.firstType !== 'job.snapshot') {
    problems.push(`first stream frame was ${state.firstType}, not job.snapshot`);
  }
  if (detail.status === 'COMPLETED' && result.ready < settings.clipCount) {
    problems.push(`COMPLETED with ${result.ready} of ${settings.clipCount} clips READY`);
  }
  if (detail.status === 'COMPLETED_PARTIAL') {
    const needed = Math.max(1, Math.ceil(settings.clipCount * MIN_READY_SHARE));
    if (result.ready < needed) problems.push(`only ${result.ready} of ${settings.clipCount} clips`);
  }
  if (Number(detail.clipCountReady ?? result.ready) !== result.ready) {
    problems.push(`job says ${detail.clipCountReady} READY, clip list has ${result.ready}`);
  }
  return problems;
}

async function runJob(entry, probe, settings, estimate, result) {
  const jobId = await createJob(entry, probe, settings, estimate);
  result.jobId = jobId;
  run.activeJobId = jobId;
  const started = Date.now();
  console.log(`      job ${jobId} approved ${usd(estimate.highMicroUsd)}`);
  let state;
  try {
    state = await followJob(jobId, deadlineFor(probe.durationMs), entry.id);
  } catch (error) {
    // Never leave a job running behind a failed follow: the next job would meet the concurrency
    // limit. Best effort: the stack may be the thing that failed.
    await request('POST', `/highlights/jobs/${jobId}/cancel`, { body: {} }).catch(() => null);
    const charged = await request('GET', `/highlights/jobs/${jobId}`).catch(() => null);
    run.spentMicroUsd += Number(charged?.data?.chargedMicroUsd ?? 0);
    run.activeJobId = null;
    throw error;
  }
  // Not finished: paused for credits, past the deadline, out of contact or interrupted. Cancel it.
  if (!TERMINAL.has(state.status)) {
    let why = `paused (${state.pauseReason})`;
    if (state.timedOut) why = 'timed out';
    else if (state.lostContact) why = 'no answer from the stack';
    else if (run.interrupted) why = 'interrupted';
    result.notes.push(`${why}, cancelled`);
    await cancelJob(jobId, state);
  }
  const read = await request('GET', `/highlights/jobs/${jobId}`).catch(() => null);
  const detail = read?.data ?? {};
  run.activeJobId = null;
  result.minutes = Math.round((Date.now() - started) / 60_000);
  result.status = detail.status ?? state.status;
  result.spentMicroUsd = Number(detail.chargedMicroUsd ?? state.chargedMicroUsd ?? 0);
  run.spentMicroUsd += result.spentMicroUsd;
  console.log(
    `      finished ${result.status} in ${result.minutes} min, charged ${usd(result.spentMicroUsd)}; run total ${usd(run.spentMicroUsd)}`,
  );
  const degraded = (detail.stages ?? []).filter((stage) =>
    ['DEGRADED', 'FAILED'].includes(stage.status),
  );
  if (degraded.length > 0) {
    result.notes.push(degraded.map((stage) => `${stage.stage} ${stage.status}`).join(', '));
  }
  result.researchNotes = (detail.researchNotes ?? []).length;
  if (!COMPLETED.has(result.status)) {
    throw new Outcome(
      'FAIL',
      `job ${result.status} ${detail.failureCode ?? state.failureCode ?? ''}`.trim(),
    );
  }
  const dir = path.join(run.dir, entry.id);
  await mkdir(dir, { recursive: true });
  const problems = await verifyClips(jobId, settings, Number(probe.durationMs), dir, result);
  problems.push(...jobProblems(detail, state, settings, result));
  if (result.status === 'COMPLETED_PARTIAL') result.notes.push('partial');
  // A job that failed a check stays for review, whatever DELETE_JOBS says.
  if (DELETE_JOBS && problems.length === 0) {
    const removed = await request('DELETE', `/highlights/jobs/${jobId}`);
    if (removed.status !== 202) problems.push(`delete answered HTTP ${removed.status}`);
  }
  if (problems.length > 0) throw new Outcome('FAIL', problems.slice(0, 4).join('; '));
}

function newResult(entry) {
  return {
    id: entry.id,
    url: entry.url,
    platform: entry.platform ?? null,
    seconds: entry.durationSeconds ?? null,
    spoken: entry.spokenLanguage ?? null,
    language: entry.job.outputLanguage,
    aspect: entry.job.aspect,
    asked: 0,
    ready: 0,
    spentMicroUsd: 0,
    verdict: 'FAIL',
    notes: [],
    clips: [],
  };
}

async function runEntry(entry) {
  const result = newResult(entry);
  console.log(`\n${entry.id}  ${entry.url}`);
  try {
    if (run.stopReason) throw new Outcome('SKIPPED', `not started: ${run.stopReason}`);
    const { settings, notes } = buildSettings(entry, run.config);
    result.asked = settings.clipCount;
    result.notes.push(...notes);
    const probe = await probeSource(entry, result);
    console.log(`      ${result.platform} ${clock(result.seconds)} "${plain(probe.title, 70)}"`);
    const estimate = await estimateJob(probe, settings, result);
    console.log(`      estimate ${usd(estimate.lowMicroUsd)}-${usd(estimate.highMicroUsd)}`);
    if (PROBE_ONLY) {
      result.verdict = 'PROBED';
      return result;
    }
    await runJob(entry, probe, settings, estimate, result);
    result.verdict = 'PASS';
  } catch (error) {
    result.verdict = error instanceof Outcome ? error.verdict : 'FAIL';
    result.notes.unshift(plain(error.message, 300));
    // A job the owner stopped with Ctrl-C was cancelled on purpose: it is not a failure of the product.
    if (run.interrupted && result.verdict === 'FAIL') result.verdict = 'SKIPPED';
  }
  return result;
}

// Every link first, in pairs (yt-dlp runs 4 at once per replica): a dead link shows up before
// any money is spent.
async function probeAll(entries) {
  const blocked = new Map();
  for (let index = 0; index < entries.length && !run.interrupted; index += PROBE_PARALLEL) {
    await Promise.all(
      entries.slice(index, index + PROBE_PARALLEL).map(async (entry) => {
        const res = await request('POST', '/highlights/sources/probe', {
          body: { url: entry.url },
        }).catch((error) => ({ status: 0, data: null, code: plain(error.message, 80) }));
        const seconds = Math.round(Number(res.data?.durationMs ?? 0) / 1000);
        const ok = res.status < 300 && res.data?.probeToken;
        if (!ok) blocked.set(entry.id, res.code ?? `HTTP ${res.status}`);
        const line = ok
          ? `${res.data.platform} ${clock(seconds)}`
          : `BLOCKED ${blocked.get(entry.id)}`;
        console.log(`  probe ${entry.id.padEnd(5)} ${line}`);
      }),
    );
  }
  return blocked;
}

function moneyCell(item) {
  if (!PROBE_ONLY) return usd(item.spentMicroUsd);
  if (!item.estimate) return '-';
  return `${usd(item.estimate.lowMicroUsd)}-${usd(item.estimate.highMicroUsd)}`;
}

function printTable(results) {
  const money = PROBE_ONLY ? 'Estimate' : 'Spent';
  const header = ['ID', 'Platform', 'Length', 'Lang', 'Aspect', 'Clips', money, 'Result', 'Notes'];
  const rows = results.map((item) => [
    item.id,
    item.platform ?? '-',
    item.seconds ? clock(item.seconds) : '-',
    item.language,
    item.aspect,
    PROBE_ONLY ? String(item.asked) : `${item.ready}/${item.asked}`,
    moneyCell(item),
    item.verdict,
    plain(item.notes.join('; '), 140),
  ]);
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => String(row[column]).length)),
  );
  const line = (row) =>
    row
      .map((cell, column) =>
        column === row.length - 1 ? cell : String(cell).padEnd(widths[column]),
      )
      .join('  ');
  console.log(`\n${line(header)}\n${widths.map((width) => '-'.repeat(width)).join('  ')}`);
  for (const row of rows) console.log(line(row));
}

// R12 as the QA design states it: refusals and skips do not count, only videos that passed every check.
function r12Missing(passed, platforms) {
  const spoken = new Set(
    passed.map((item) => item.spoken).filter((code) => /^[a-z]{2}$/u.test(code)),
  );
  const missing = [];
  if (passed.length < R12_MIN_VIDEOS) missing.push(`${R12_MIN_VIDEOS - passed.length} more videos`);
  if (platforms.size < R12_MIN_PLATFORMS) {
    missing.push(`${R12_MIN_PLATFORMS - platforms.size} more platforms`);
  }
  if (!passed.some((item) => Number(item.seconds) >= R12_LONG_SECONDS))
    missing.push('a 2 h+ video');
  if (!passed.some((item) => item.spoken === 'ar' || item.language === 'ar')) {
    missing.push('an Arabic video or output');
  }
  if (spoken.size < R12_MIN_SPOKEN_LANGUAGES) {
    missing.push(`${R12_MIN_SPOKEN_LANGUAGES - spoken.size} more spoken languages`);
  }
  return missing;
}

function r12Line(passed, platforms) {
  const missing = r12Missing(passed, platforms);
  const counted = `${passed.length} videos passed on ${platforms.size} platforms`;
  const rule = `${R12_MIN_VIDEOS}+ videos, ${R12_MIN_PLATFORMS}+ platforms, a 2 h+ video, Arabic, ${R12_MIN_SPOKEN_LANGUAGES}+ spoken languages`;
  return `R12 (${rule}): ${missing.length === 0 ? 'met' : `not met, missing ${missing.join(', ')}`}; ${counted}`;
}

function summarize(results) {
  const tally = {};
  for (const item of results) tally[item.verdict] = (tally[item.verdict] ?? 0) + 1;
  const passed = results.filter((item) => item.verdict === 'PASS');
  const platforms = new Set(passed.map((item) => item.platform));
  console.log(
    `\n${Object.entries(tally)
      .map(([verdict, n]) => `${verdict} ${n}`)
      .join(', ')}`,
  );
  if (PROBE_ONLY) {
    const high = results.reduce((sum, item) => sum + Number(item.estimate?.highMicroUsd ?? 0), 0);
    console.log(`a full run approves up to ${usd(high)}; the cap is ${usd(MAX_MICRO_USD)}`);
    return results.some((item) => item.verdict !== 'PROBED') ? 1 : 0;
  }
  console.log(`spent ${usd(run.spentMicroUsd)} of ${usd(MAX_MICRO_USD)}`);
  console.log(r12Line(passed, platforms));
  if (results.some((item) => item.verdict === 'FAIL' || item.verdict === 'BLOCKED')) return 1;
  return results.some((item) => item.verdict === 'SKIPPED') ? 3 : 0;
}

async function writeReport(results) {
  const file =
    process.env.HIGHLIGHT_QA_REPORT ?? path.join(os.tmpdir(), `highlight-qa-${run.id}.json`);
  const report = {
    runId: run.id,
    base: BASE,
    finishedAt: new Date().toISOString(),
    probeOnly: PROBE_ONLY,
    models: run.models,
    capMicroUsd: MAX_MICRO_USD,
    spentMicroUsd: run.spentMicroUsd,
    results,
  };
  await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`report: ${file}`);
}

// Ctrl-C once: cancel the running job, let the run wind down (table, report, clean-up) and exit 130.
// Ctrl-C twice: leave at once. The run is not cut short with process.exit() the first time because
// that aborts Node on Windows while a fetch socket is closing.
async function onInterrupt() {
  if (run.interrupted) process.exit(130);
  run.interrupted = true;
  run.interruptedAt = Date.now();
  console.log('\ninterrupted: cancelling the running job (Ctrl-C again leaves at once)');
  if (run.activeJobId) {
    await request('POST', `/highlights/jobs/${run.activeJobId}/cancel`, { body: {} }).catch(() =>
      console.log('      the cancel did not go through: cancel the job in the UI'),
    );
  }
}

async function main() {
  assertLocalStack();
  if (!EMAIL || !PASSWORD)
    throw new Outcome('STOP', 'set ADMIN_EMAIL/ADMIN_PASSWORD (or HIGHLIGHT_QA_*)');
  const entries = await loadCorpus(CORPUS);
  await logIn();
  run.config = await readConfig();
  run.models = parseModels(MODELS_SPEC, run.config.limits);
  const limits = run.config.limits ?? {};
  console.log(`Highlight Studio QA on ${BASE}, run ${run.id}, ${entries.length} entries`);
  console.log(
    `picks: ${run.models.map((pick) => `${pick.provider}:${pick.model}`).join(', ')}; cap ${usd(MAX_MICRO_USD)}`,
  );
  console.log(
    `policy v${run.config.policyVersion}: ${Math.round((limits.maxSourceSeconds ?? 0) / 60)} min per video, ${limits.maxClips} clips, ${limits.jobsPerDay} jobs a day, ${limits.concurrentJobs} at once; YouTube upload ${run.config.youtubeUpload}`,
  );
  if (!PROBE_ONLY && entries.length > Number(limits.jobsPerDay ?? Infinity)) {
    console.log(`warning: ${entries.length} jobs, the plan allows ${limits.jobsPerDay} a day`);
  }
  run.dir = await mkdtemp(path.join(os.tmpdir(), 'highlight-qa-'));
  process.on('SIGINT', () => void onInterrupt());
  try {
    return await runEntries(entries);
  } finally {
    if (KEEP_CLIPS) console.log(`clips kept in ${run.dir}`);
    else await rm(run.dir, { recursive: true, force: true });
  }
}

async function runEntries(entries) {
  // A probe-only run probes each link once, in runEntry.
  const blocked = PROBE_ONLY ? new Map() : await probeAll(entries);
  for (const entry of entries) {
    if (run.interrupted) {
      const result = newResult(entry);
      result.verdict = 'SKIPPED';
      result.notes.push('interrupted before it started');
      run.results.push(result);
    } else if (blocked.has(entry.id)) {
      const result = newResult(entry);
      result.verdict = 'BLOCKED';
      result.notes.push(`probe refused: ${blocked.get(entry.id)}`);
      run.results.push(result);
    } else {
      run.results.push(await runEntry(entry));
    }
  }
  printTable(run.results);
  const code = summarize(run.results);
  await writeReport(run.results);
  return run.interrupted ? 130 : code;
}

// The exit code is set, not forced: process.exit() while a fetch socket is closing aborts Node on
// Windows with a libuv assertion (exit 127), and the table above is the result that matters.
main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`${error instanceof Outcome ? 'STOP' : 'FAIL'}  ${plain(error.message, 300)}`);
    process.exitCode = 2;
  });
