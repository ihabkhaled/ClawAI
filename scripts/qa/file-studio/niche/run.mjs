#!/usr/bin/env node
/**
 * Runs scripts/qa/file-studio/cases/niche.mjs: makes every file with the real source of
 * claw-file-generation-service (no database, network or model), then opens each one in a throwaway
 * container with other people's readers and compares.
 *
 *   docker build -t claw-niche-readers:tmp scripts/qa/file-studio/niche
 *   node scripts/qa/file-studio/niche/run.mjs [--only ics] [--out <dir>] [--image <name>]
 *
 * --service <image> draws the pictures inside a built claw-file-generation-service image. Needed where
 * Windows blocks the native Typst module, and closer to production anywhere.
 *
 * <out>/png holds one picture per drawable file: look at them, a passing check is not a good picture.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { createServer } from 'vite';

import { cases } from '../cases/niche.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(here, '../../../..');
const service = path.join(repository, 'apps/claw-file-generation-service');
const { values: flags } = parseArgs({
  options: {
    only: { type: 'string', default: '' },
    out: { type: 'string' },
    image: { type: 'string', default: 'claw-niche-readers:tmp' },
    service: { type: 'string' },
  },
});
const out = path.resolve(flags.out ?? mkdtempSync(path.join(tmpdir(), 'claw-niche-')));
const filesDir = path.join(out, 'files');
rmSync(filesDir, { recursive: true, force: true });
mkdirSync(filesDir, { recursive: true });

function readers(command) {
  const mounts = ['-v', `${here}:/qa:ro`, '-v', `${out}:/w`];
  const limits = ['--network', 'none', '--memory', '2g', '--cpus', '2'];
  const done = spawnSync(
    'docker',
    ['run', '--rm', ...limits, ...mounts, flags.image, 'python', '/qa/readers.py', command, '/w'],
    { stdio: 'inherit', windowsHide: true },
  );
  if (done.status !== 0) {
    throw new Error(`readers.py ${command} failed`);
  }
}

const server = await createServer({
  root: service,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
});
const load = (file) => server.ssrLoadModule(path.join(repository, file).replaceAll('\\', '/'));
const base = 'apps/claw-file-generation-service/src/modules';
const nicheModule = await load(`${base}/niche-formats/index.ts`);
const visuals = await load(`${base}/visuals/index.ts`);
const projects = await load(`${base}/project-bundle/index.ts`);
const translation = await load(`${base}/document-translation/index.ts`);
const { buildQr } = await load('apps/claw-convert-worker/src/engines/image/qr.utility.ts');
const { imageEngineSettings } = await load(
  'packages/shared-convert/src/settings/image.settings.ts',
);

const defaults = (registry) =>
  Object.fromEntries(Object.entries(registry.settings).map(([name, item]) => [name, item.default]));
const made = (file) => readFileSync(path.join(filesDir, file));
const refusal = (reason, detail = '') => ({ refused: String(reason), detail });

function sourceOf(item) {
  if (item.fixture !== undefined) {
    return readFileSync(path.join(out, 'fixtures', item.fixture));
  }
  return item.output === undefined ? Buffer.from(item.text ?? '') : made(item.output);
}

/** Answers from the case; faults spoil them the way a real model does. */
function scriptedModel({ answers = {}, faults = {} }) {
  let calls = 0;
  const usage = { inputTokens: 1, outputTokens: 1, provider: 'SCRIPT', model: 'scripted' };
  return {
    translate: async ({ segments }) => {
      calls += 1;
      const known = segments.map(({ id, text }) => {
        const said = faults.echo ? text : (answers[text] ?? `⟪${text}⟫`);
        return { id, text: faults.stripMarks ? said.replaceAll(/⟦\/?\d+⟧/gu, '') : said };
      });
      return { segments: calls === 1 ? known.slice(faults.dropFirst ?? 0) : known, ...usage };
    },
  };
}

const DRAW = `const read = async () => { let text = ''; for await (const part of process.stdin) text += part; return JSON.parse(text); };
Promise.all([read(), import('/app/dist/modules/visuals/index.js')]).then(async ([item, visuals]) => {
  const { files } = await visuals.renderVisual(item.spec, item.options);
  process.stdout.write(JSON.stringify({ bytes: Buffer.from(files[0].bytes).toString('base64') }));
}).catch((error) => process.stdout.write(JSON.stringify({ refused: error.check ?? error.message })));`;

/** One picture by the compiled service of the image, with no network. */
function drawnInImage(spec, options) {
  const done = spawnSync(
    'docker',
    ['run', '--rm', '-i', '--network', 'none', '--entrypoint', 'node', flags.service, '-e', DRAW],
    {
      input: JSON.stringify({ spec, options }),
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 2 ** 27,
    },
  );
  if (done.status !== 0) {
    return refusal('image', done.stderr);
  }
  const reply = JSON.parse(done.stdout);
  return reply.refused === undefined ? Buffer.from(reply.bytes, 'base64') : refusal(reply.refused);
}

const makers = {
  niche: async (item) => {
    const result = await nicheModule.buildNicheFile({
      input: item.from ?? 'json',
      output: item.out,
      bytes: item.spec === undefined ? sourceOf(item) : Buffer.from(JSON.stringify(item.spec)),
      values: defaults(nicheModule.nicheFormatSettings),
    });
    return result.ok ? result.bytes : refusal(result.errorParams.reason ?? result.errorCode);
  },
  visual: async (item) => {
    try {
      const options = { formats: [item.out], csv: item.csv };
      if (flags.service !== undefined) {
        return drawnInImage(JSON.stringify(item.spec), options);
      }
      const { files } = await visuals.renderVisual(JSON.stringify(item.spec), options);
      return files[0].bytes;
    } catch (error) {
      return refusal(error.check ?? error.message);
    }
  },
  project: async (item) => {
    const files = Object.entries(item.files);
    const framed = files.map(([name, text]) => {
      return `<<<CLAW_FILE ${name}>>>\n${text}<<<CLAW_END ${name}>>>`;
    });
    const plan = { files: files.map(([name]) => ({ path: name })), ...item.manifest };
    const result = await projects.buildProjectBundle({
      manifestText: JSON.stringify(plan),
      batches: [framed.join('\n')],
      baseZip: item.output === undefined ? undefined : made(item.output),
      options: item.options,
      limits: defaults(projects.projectBundleSettings),
    });
    return result.ok ? result.zip : refusal(result.reason, JSON.stringify(result.issues));
  },
  translation: async (item) => {
    const translator = new translation.DocumentTranslator(scriptedModel(item), {
      reserve: async () => ({ ok: true }),
      finalize: async () => {},
      release: async () => {},
    });
    const result = await translator.translate({
      bytes: sourceOf(item),
      format: item.out,
      targetLanguage: item.language,
      userId: 'qa',
      requestId: item.id,
    });
    return result.ok ? result.output : refusal(result.errorParams.reason);
  },
  qr: async (item) => {
    const settings = defaults(imageEngineSettings);
    return buildQr(Buffer.from(item.text), item.out, undefined, { settings });
  },
};

/** Every value `wanted` names is in `got`; lists of plain values are compared whole. */
function differences(wanted, got, at) {
  if (Array.isArray(wanted) && wanted.some((value) => value?.constructor === Object)) {
    return Array.isArray(got) && got.length === wanted.length
      ? wanted.flatMap((value, index) => differences(value, got[index], `${at}[${index}]`))
      : [`${at}: wanted ${wanted.length} entries, read ${JSON.stringify(got)}`];
  }
  if (wanted?.constructor === Object) {
    return Object.entries(wanted).flatMap(([key, value]) =>
      differences(value, got?.[key], `${at}.${key}`),
    );
  }
  return isDeepStrictEqual(wanted, got)
    ? []
    : [`${at}: wanted ${JSON.stringify(wanted)}, read ${JSON.stringify(got)}`];
}

/** A PDF sets ligatures, typographic quotes and its own spacing. */
const flat = (text) =>
  text
    .normalize('NFKC')
    .replaceAll(/[“”]/gu, '"')
    .replaceAll(/[ \u00A0]+/gu, ' ');

function judge(item, facts) {
  if (facts.unreadable !== undefined) {
    return [`unreadable: ${facts.unreadable}`];
  }
  const text = String(facts.text ?? '');
  const drawn = ['pdf', 'tex', 'epub'].includes(item.out);
  const has = (part) => text.includes(part) || (drawn && flat(text).includes(flat(part)));
  const missing = (item.contains ?? []).filter((part) => !has(part));
  const extra = (item.lacks ?? []).filter((part) => text.includes(part));
  return [
    ...differences(item.expect ?? {}, facts, 'facts'),
    ...missing.map((part) => `text lacks ${JSON.stringify(part)}: ${JSON.stringify(text)}`),
    ...extra.map((part) => `text has ${JSON.stringify(part)}: ${JSON.stringify(text)}`),
    ...(facts.colours !== undefined && facts.colours < 2 ? ['the picture is blank'] : []),
  ];
}

/** `--only` also makes the files the chosen cases read. */
const chosen = cases.filter((item) => item.id.includes(flags.only));
const needed = new Set(chosen.flatMap((item) => (item.output ? [item.output] : [])));
const running = cases.filter(
  (item) => chosen.includes(item) || needed.has(`${item.id}.${item.out}`),
);
if (running.some((item) => item.fixture !== undefined)) {
  readers('fixtures');
}
const outcomes = new Map();
const outputs = [];
for (const item of running) {
  let result;
  try {
    result = await makers[item.engine](item);
  } catch (error) {
    result = refusal('threw', error instanceof Error ? error.stack : String(error));
  }
  if (result.refused === undefined) {
    const file = `${item.id}.${item.out}`;
    writeFileSync(path.join(filesDir, file), result);
    outputs.push({ file, format: item.out, read: item.read });
    outcomes.set(item.id, item.refused === undefined ? [] : [`made a file, not ${item.refused}`]);
  } else {
    const fine = result.refused === item.refused;
    outcomes.set(item.id, fine ? [] : [`refused: ${result.refused} ${result.detail}`]);
  }
}
await server.close();
writeFileSync(path.join(out, 'outputs.json'), JSON.stringify(outputs));
readers('read');
const facts = JSON.parse(readFileSync(path.join(out, 'facts.json'), 'utf8'));

let failed = 0;
for (const item of running) {
  const read = facts[`${item.id}.${item.out}`];
  const made = outcomes.get(item.id);
  const problems = made.length === 0 && read !== undefined ? judge(item, read) : made;
  failed += problems.length === 0 ? 0 : 1;
  console.log(`${problems.length === 0 ? 'PASS' : 'FAIL'}  ${item.id}`);
  for (const problem of problems) {
    console.log(`      ${problem.slice(0, 600)}`);
  }
}
const passed = running.length - failed;
console.log(`${passed} passed, ${failed} failed, ${outputs.length} files opened; see ${out}`);
process.exitCode = failed === 0 ? 0 : 1;
