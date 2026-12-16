#!/usr/bin/env node
// Sends each clip to POST /files/transcribe-text (the billed read the web app uses for voice notes) and scores it.
//
//   node scripts/qa/stt-accuracy/transcribe-and-score.mjs [--base=https://claw-ai.co/api/v1] [--only=ar-msa,fr]
//        [--limit=100] [--concurrency=1|2] [--include-real] [--label=before-fix]
//
// Clips: .clawai-lab/stt-accuracy/audio/<itemId>__<voice>.<ext>  (from synthesize.mjs)
// Real recordings (optional, private): .clawai-lab/stt-accuracy/real/<lang>__<name>.<ext> + <lang>__<name>.txt
// Output: .clawai-lab/stt-accuracy/results/<timestamp>.json and a table on stdout. Credentials are read from the
// git-ignored accounts file into memory and are never printed or written. Never above 2 requests at a time.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import {
  AUDIO_DIR,
  DEFAULT_BASE,
  MIME_BY_EXT,
  REAL_DIR,
  RESULTS_DIR,
  arg,
  call,
  ensureDir,
  errorCode,
  loadCorpus,
  login,
  sleep,
} from './lib.mjs';
import { barFor, brandErrorRate, errorRate, numericErrorRate, pool } from './score.mjs';

const base = arg('base', DEFAULT_BASE);
const limit = Number(arg('limit', 0)) || Infinity;
const concurrency = Math.min(2, Math.max(1, Number(arg('concurrency', 1)) || 1));
const only = arg('only', '') ? String(arg('only')).split(',') : null;
const label = String(arg('label', ''));
const corpus = new Map(loadCorpus().map((i) => [i.id, i]));
const SCRIPT_OF = { ar: 'arabic', hi: 'devanagari', ja: 'cjk', zh: 'cjk', ru: 'cyrillic' };

function collectClips() {
  const clips = [];
  const list = (dir) => (existsSync(dir) ? readdirSync(dir) : []);
  for (const f of list(AUDIO_DIR)) {
    const ext = extname(f).slice(1);
    if (!MIME_BY_EXT[ext]) continue;
    const [id, voice = 'unknown'] = f.slice(0, -ext.length - 1).split('__');
    const item = corpus.get(id);
    if (!item) continue;
    clips.push({ file: resolve(AUDIO_DIR, f), name: f, ext, voice, source: 'tts', item });
  }
  if (arg('include-real', false)) {
    for (const f of list(REAL_DIR)) {
      const ext = extname(f).slice(1);
      const txt = resolve(REAL_DIR, `${f.slice(0, -ext.length - 1)}.txt`);
      if (!MIME_BY_EXT[ext] || !existsSync(txt)) continue;
      const language = f.split('__')[0];
      const item = {
        id: `real-${f}`,
        language,
        accent: 'real recording',
        scriptKind: SCRIPT_OF[language] ?? 'latin',
        tags: ['real'],
        reference: readFileSync(txt, 'utf8').trim(),
      };
      clips.push({
        file: resolve(REAL_DIR, f),
        name: f,
        ext,
        voice: 'human',
        source: 'real',
        item,
      });
    }
  }
  return clips
    .filter((c) => !only || only.some((o) => c.item.id.startsWith(o) || c.item.language === o))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, limit);
}

async function transcribe(token, clip) {
  const body = {
    fileName: clip.name,
    mimeType: MIME_BY_EXT[clip.ext],
    contentBase64: readFileSync(clip.file).toString('base64'),
  };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const t0 = Date.now();
    const res = await call(base, token, 'POST', '/files/transcribe-text', body);
    const code = errorCode(res.data);
    if (res.status === 429 || /BUSY/.test(code)) {
      await sleep(3000 * (attempt + 1));
      continue;
    }
    return { status: res.status, code, data: res.data, ms: Date.now() - t0 };
  }
  return { status: 429, code: 'BUSY', data: null, ms: 0 };
}

function scoreClip(clip, res) {
  const { item } = clip;
  const base0 = {
    id: item.id,
    file: clip.name,
    source: clip.source,
    language: item.language,
    accent: item.accent,
    voice: clip.voice,
    format: clip.ext,
    tags: item.tags,
    httpStatus: res.status,
    ms: res.ms,
  };
  if (res.status !== 200 || typeof res.data?.text !== 'string')
    return { ...base0, ok: false, errorCode: res.code || `HTTP_${res.status}` };
  const text = res.data.text;
  return {
    ...base0,
    ok: true,
    provider: res.data.provider,
    model: res.data.model ?? null,
    durationSeconds: res.data.durationSeconds ?? null,
    reference: item.reference,
    hypothesis: text,
    bar: barFor(item),
    errorRate: errorRate(item.reference, text, item.language),
    numeric: numericErrorRate(item.reference, text, item.language),
    brand: brandErrorRate(item.reference, text, item.language, item.scriptKind),
  };
}

function summarise(rows, keyOf) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    (groups.get(k) ?? groups.set(k, []).get(k)).push(r);
  }
  return [...groups].map(([key, list]) => {
    const good = list.filter((r) => r.ok);
    const er = pool(good.map((r) => r.errorRate));
    const num = pool(good.map((r) => r.numeric));
    const brand = pool(good.map((r) => r.brand));
    const bar = good.length ? good.reduce((s, r) => s + r.bar, 0) / good.length : null;
    return {
      key,
      clips: list.length,
      failed: list.length - good.length,
      unit: good[0]?.errorRate.unit ?? '-',
      errorRate: er.rate,
      numericRate: num.rate,
      numericN: num.length,
      brandRate: brand.rate,
      brandN: brand.length,
      bar,
      pass: er.rate !== null && bar !== null ? er.rate <= bar : null,
    };
  });
}

const pct = (v) =>
  v === null || v === undefined ? '  -  ' : `${(v * 100).toFixed(1)}%`.padStart(6);
function printTable(title, rows) {
  console.log(`\n${title}`);
  console.log(
    'group'.padEnd(22) + 'clips fail unit   rate    bar  num(n)        brand(n)      pass',
  );
  for (const r of rows) {
    console.log(
      `${r.key.padEnd(22)}${String(r.clips).padStart(5)} ${String(r.failed).padStart(4)} ${r.unit.padEnd(4)} ${pct(r.errorRate)} ${pct(r.bar)} ${pct(r.numericRate)}(${r.numericN})`.padEnd(
        70,
      ) + `${pct(r.brandRate)}(${r.brandN})  ${r.pass === null ? '-' : r.pass ? 'PASS' : 'FAIL'}`,
    );
  }
}

const clips = collectClips();
if (!clips.length) {
  console.log(
    'no clips found: run synthesize.mjs first (or add real recordings and pass --include-real)',
  );
  process.exit(1);
}
console.log(`${clips.length} clips, concurrency ${concurrency}, base ${base}`);
const token = await login(base);
const rows = [];
let next = 0;
async function worker() {
  while (next < clips.length) {
    const clip = clips[next];
    next += 1;
    const row = scoreClip(clip, await transcribe(token, clip));
    rows.push(row);
    console.log(
      row.ok
        ? `${row.ok ? 'ok  ' : ''} ${row.id} ${row.errorRate.unit} ${(row.errorRate.rate * 100).toFixed(0)}%`
        : `FAIL ${row.id} ${row.errorCode}`,
    );
    await sleep(500);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));
rows.sort((a, b) => a.file.localeCompare(b.file));

const byGroup = summarise(rows, (r) => `${r.language} ${r.accent}`);
const byFormat = summarise(
  rows.filter((r) => r.ok),
  (r) => `format ${r.format}`,
);
const overallNumeric = pool(rows.filter((r) => r.ok).map((r) => r.numeric));
printTable('Per language and accent', byGroup);
printTable('Per audio format', byFormat);
console.log(
  `\nnumeric error overall: ${pct(overallNumeric.rate)} of ${overallNumeric.length} digit tokens (bar ${pct(0.05)})`,
);

ensureDir(RESULTS_DIR);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = resolve(RESULTS_DIR, `${stamp}.json`);
writeFileSync(
  out,
  JSON.stringify(
    {
      createdAt: new Date().toISOString(),
      label,
      base,
      clips: rows.length,
      byGroup,
      byFormat,
      overallNumeric,
      results: rows,
    },
    null,
    1,
  ),
);
console.log(`results: ${out}`);
