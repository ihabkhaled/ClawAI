#!/usr/bin/env node
// CI parity gate (rules/23, skills/never-push-a-red-github-check.md).
//
// The incident: GitHub job `ai-native-os / Deploy rehearsal` ran `npm run knowledge:test:rehearsal`
// after only `setup-node`, with no dependency install, and failed with ERR_MODULE_NOT_FOUND 'yaml'.
// Locally (node_modules present) and in the Linux receipt (which runs `npm ci` first) the same script
// passed, so nothing caught it before the push.
//
// This gate finds every workflow job that has NO install step (no ./.github/actions/prepare, no
// npm ci / npm install / pnpm install / yarn install), takes its plain `run:` steps (`npm run <script>`,
// `npm test`, `node <file>`, `npx <bin>`) and runs them in a CLEAN export of the committed tree: `git archive`
// into a fresh directory OUTSIDE the repository, no node_modules, a minimal environment, CI=true. Jobs
// that do install are out of scope (the Linux receipt covers them). Anything with an expression, a
// secret, a matrix value, docker, curl, git push or another multi-line script is listed as skipped.
//
//   node tools/gates/ci-parity.mjs [--changed | --all] [--staged | --tree=<sha>] [--base=<ref>]
//                                  [--no-cache] [--list]
//
//   --changed  (default) only steps whose inputs the diff against the base touches
//   --all      every selected step (gates:receipt)
//   --staged   the tree of the index (git write-tree) instead of HEAD^{tree}
//
// A pass is cached by tree + job + command + Node major + this tool's own hash in
// .ai/local/ci-parity-receipt.json, so a second run on the same tree is instant.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { normalizeEol } from '../lib/fact.mjs';
import { GIT_MAX_BUFFER_BYTES, resolveDefaultBase } from '../lib/git.mjs';
import { npmInvocation } from '../lib/npm.mjs';
import { REPO_ROOT, isMain } from '../lib/repo.mjs';
import { scrub } from '../slice/lib/land-runner.mjs';

export const CACHE_REL = '.ai/local/ci-parity-receipt.json';
const CACHE_VERSION = 1;
const CACHE_ENTRIES = 400;
const TAIL_LINES = 40;
// milliseconds per minute, used to turn a workflow's `timeout-minutes` into a deadline.
const MS_PER_MINUTE = 60_000;
// the lead's rule caps one parity step at ten minutes whatever the workflow allows.
const STEP_CAP_MINUTES = 10;
const INSTALL_USES = /(?:^|\/)\.github\/actions\/prepare(?:@|$)/u;
const INSTALL_RUN =
  /(?:^|[\s;&|(])(?:npm\s+(?:ci|install|i)|pnpm\s+(?:install|i)|yarn\s+install)\b/u;
const SCRIPT_NAME = /^[A-Za-z0-9_:.-]+$/u;
const CONTEXT_REF = /\b(?:github|needs|matrix|secrets|env|steps|inputs|vars|runner|job)\./u;
const MULTI_LINE = 'multi-line shell script';
const FILE_TOKEN = /[A-Za-z0-9_@./-]+\.(?:mjs|cjs|js|ts)\b/gu;
// `node tools/x.mjs` inside a longer script: its imports are still checked in a clean checkout.
const NODE_FILE_IN_SCRIPT =
  /(?:^|[\s;&|(`])node\s+(?:--[\w-]+(?:=\S+)?\s+)*((?:\.\/)?[\w@./-]+\.(?:mjs|cjs|js))\b/gu;
const STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gu;
const BUILTINS = new Set(builtinModules);

/**
 * js-yaml is a dependency, so it must not be a static import: this file is loaded by tools that run
 * in jobs with no install (tools/affected/index.mjs does, in the CI "Detect affected workspaces" job).
 */
function loadYaml() {
  return createRequire(import.meta.url)('js-yaml');
}
/** Changes to these files can alter what a clean checkout resolves for every step. */
const ROOT_INVARIANT = /^(?:package\.json|package-lock\.json|\.nvmrc|\.npmrc|\.github\/actions\/)/u;

// ------------------------------------------------------------------ git IO

function git(args, { cwd = REPO_ROOT, input } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    input,
    encoding: input === undefined ? 'utf8' : undefined,
    maxBuffer: GIT_MAX_BUFFER_BYTES,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    const detail = String(result.stderr ?? result.error?.message ?? '').trim();
    throw new Error(`git ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`);
  }
  return String(result.stdout).trim();
}

function showAt(tree, rel, cwd) {
  try {
    return git(['show', `${tree}:${rel}`], { cwd });
  } catch {
    return null;
  }
}

function listAt(tree, rel, cwd) {
  try {
    return git(['ls-tree', '--name-only', `${tree}:${rel}`], { cwd })
      .split(/\r?\n/u)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Files changed between the merge base of `base` and HEAD and `tree`, or null when no base resolves. */
export function changedFilesSince(base, tree, cwd = REPO_ROOT) {
  try {
    let from = base;
    try {
      from = git(['merge-base', base, 'HEAD'], { cwd });
    } catch {
      // A base that shares no history with HEAD is compared as-is.
    }
    // -z: git quotes a non-ASCII name otherwise, and a quoted name matches no workspace.
    return git(['diff', '--name-only', '-z', '--no-renames', from, tree], { cwd })
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

// -------------------------------------------------------------- plan: parse

/** Split one shell-free command line into words; null when it needs a real shell. */
function words(line) {
  const out = [];
  const re = /"([^"$`\\]*)"|'([^']*)'|(\S+)/gu;
  let consumed = 0;
  for (const m of line.matchAll(re)) {
    if (line.slice(consumed, m.index).trim() !== '') return null;
    // A bare word with a shell metacharacter (variable, pipe, glob, redirect) needs a real shell.
    if (m[3] !== undefined && /[$`;&|<>()*?{}\\"']/u.test(m[3])) return null;
    out.push(m[1] ?? m[2] ?? m[3]);
    consumed = m.index + m[0].length;
  }
  return line.slice(consumed).trim() === '' ? out : null;
}

/** Classify a `run:` string: { kind, file?, script?, bin?, args } or { skip: reason }. */
export function classifyCommand(run) {
  const text = String(run).trim();
  if (text === '') return { skip: 'empty command' };
  if (/\r?\n/u.test(text)) return { skip: MULTI_LINE };
  if (text.includes('${{')) return { skip: 'contains an expression' };
  const parts = words(text);
  if (parts === null) return { skip: 'needs a real shell (variables, pipes or redirects)' };
  const [head, ...rest] = parts;
  if (head === 'npm' && rest[0] === 'run' && SCRIPT_NAME.test(rest[1] ?? '')) {
    const extra = rest.slice(2);
    return { kind: 'npm-run', script: rest[1], args: extra[0] === '--' ? extra.slice(1) : extra };
  }
  if (head === 'npm' && (rest[0] === 'test' || rest[0] === 't'))
    return { kind: 'npm-run', script: 'test', args: rest.slice(1).filter((a) => a !== '--') };
  if (head === 'node' && /^[A-Za-z0-9_./-]+\.(?:mjs|cjs|js)$/u.test(rest[0] ?? ''))
    return { kind: 'node', file: rest[0].replace(/^\.\//u, ''), args: rest.slice(1) };
  if (head === 'npx') {
    const [first, ...args] = rest[0] === '--yes' || rest[0] === '-y' ? rest.slice(1) : rest;
    return /^[A-Za-z0-9@_./-]+$/u.test(first ?? '')
      ? { kind: 'npx', bin: first, args }
      : { skip: 'npx with flags other than --yes' };
  }
  return { skip: `not a plain npm/node/npx command (${head})` };
}

/** The `node <file>` entry points a multi-line script runs. */
export function nodeFilesIn(script) {
  return [
    ...new Set(
      [...String(script).matchAll(NODE_FILE_IN_SCRIPT)].map((m) => m[1].replace(/^\.\//u, '')),
    ),
  ];
}

/**
 * Walk the static import graph of `files` inside `root` and report every bare package (not a Node
 * built-in, not a relative path) a module needs at load time. In a job with no install these cannot
 * resolve. Dynamic `import()` and `createRequire(...)` are deliberately not followed: they only run
 * on the path that needs them.
 */
export function findBarePackageImports(files, root) {
  const seen = new Set();
  const found = [];
  const walk = (rel, chain) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const file = join(root, rel);
    if (!existsSync(file)) {
      found.push({ pkg: `(missing file ${rel})`, chain });
      return;
    }
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(STATIC_IMPORT)) {
      const spec = m[1];
      if (spec.startsWith('node:') || BUILTINS.has(spec)) continue;
      if (spec.startsWith('.')) {
        walk(join(dirname(rel), spec).replace(/\\/gu, '/'), [...chain, rel]);
        continue;
      }
      found.push({ pkg: spec, chain: [...chain, rel] });
    }
  };
  for (const f of files) walk(f, []);
  return found;
}

/** True when a job installs dependencies, so a clean checkout is not what it runs on. */
export function jobInstalls(job) {
  return (job.steps ?? []).some(
    (s) => INSTALL_USES.test(String(s.uses ?? '')) || INSTALL_RUN.test(String(s.run ?? '')),
  );
}

function parseMajor(value) {
  const m = /(\d{2,})/u.exec(String(value ?? ''));
  return m ? Number(m[1]) : null;
}

/** The Node major the job's setup-node asks for (reads node-version-file from the tree). */
function nodeMajorOf(job, readTreeFile) {
  for (const step of job.steps ?? []) {
    if (!/actions\/setup-node/u.test(String(step.uses ?? ''))) continue;
    const w = step.with ?? {};
    if (w['node-version'] && !String(w['node-version']).includes('${{'))
      return parseMajor(w['node-version']);
    if (w['node-version-file'] && !String(w['node-version-file']).includes('${{'))
      return parseMajor(readTreeFile(String(w['node-version-file'])));
  }
  return null;
}

function timeoutMs(step, job) {
  const raw = step['timeout-minutes'] ?? job['timeout-minutes'];
  const minutes = typeof raw === 'number' && raw > 0 ? raw : STEP_CAP_MINUTES;
  return Math.min(minutes, STEP_CAP_MINUTES) * MS_PER_MINUTE;
}

function literalEnv(...sources) {
  const out = {};
  for (const source of sources) {
    for (const [k, v] of Object.entries(source ?? {})) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
        if (!String(v).includes('${{')) out[k] = String(v);
    }
  }
  return out;
}

function stepSkipReason(step, job) {
  if (typeof step.run !== 'string') return null; // an action step: not our business
  const blob = JSON.stringify({ e: step.env, i: step.if, w: step['working-directory'] });
  if (blob.includes('${{') || /secrets\./u.test(blob)) return 'uses an expression or a secret';
  if (typeof step.if === 'string' && CONTEXT_REF.test(step.if))
    return 'conditional on a workflow context value';
  if (job.container || job.services) return 'job runs in a container/with services';
  if ((job.steps ?? []).some((s) => /download-artifact/u.test(String(s.uses ?? ''))))
    return 'needs artifacts another job produced';
  if (typeof step.shell === 'string' && !/^(?:bash|sh)(?:\s|$)/u.test(step.shell))
    return `shell ${step.shell}`;
  const workdir = step['working-directory'];
  if (typeof workdir === 'string' && (workdir.startsWith('/') || workdir.includes('..')))
    return 'working-directory leaves the checkout';
  return null;
}

/**
 * Every workflow job without an install step and its plan:
 * [{ workflow, job, jobName, nodeMajor, steps: [{ name, command, run, timeoutMs, env, workdir, inputs }], skipped: [{ step, reason }] }]
 */
export function planJobs({ tree, cwd = REPO_ROOT, readFile, listWorkflows }) {
  const read = readFile ?? ((rel) => showAt(tree, rel, cwd));
  const files = (listWorkflows ?? (() => listAt(tree, '.github/workflows', cwd)))().filter((f) =>
    /\.ya?ml$/u.test(f),
  );
  const plan = [];
  for (const file of files) {
    let doc;
    try {
      doc = loadYaml().load(read(`.github/workflows/${file}`) ?? '') ?? {};
    } catch (error) {
      throw new Error(`.github/workflows/${file} is not valid YAML: ${error.message}`);
    }
    for (const [jobId, job] of Object.entries(doc.jobs ?? {})) {
      if (!job || !Array.isArray(job.steps) || jobInstalls(job)) continue;
      const entry = {
        workflow: file,
        job: jobId,
        jobName: String(job.name ?? jobId),
        nodeMajor: nodeMajorOf(job, read),
        steps: [],
        skipped: [],
      };
      for (const step of job.steps) {
        const label = String(step.name ?? step.run ?? '').split(/\r?\n/u)[0];
        const reason = stepSkipReason(step, job);
        if (typeof step.run !== 'string') continue;
        // Whatever stops a multi-line script from being replayed, the node files it starts still have
        // to load with no install: that part needs no environment, secret or context.
        const files = /\r?\n/u.test(step.run) ? nodeFilesIn(step.run) : [];
        if (files.length > 0)
          entry.steps.push({
            name: `${label} (imports of ${files.join(', ')})`,
            run: `imports ${files.join(' ')}`,
            command: { kind: 'imports', files },
            timeoutMs: timeoutMs(step, job),
            env: {},
            workdir: '.',
          });
        if (reason) {
          entry.skipped.push({ step: label, reason });
          continue;
        }
        const command = classifyCommand(step.run);
        if (command.skip) {
          entry.skipped.push({ step: label, reason: command.skip });
          continue;
        }
        entry.steps.push({
          name: label,
          run: step.run.trim(),
          command,
          timeoutMs: timeoutMs(step, job),
          env: literalEnv(doc.env, job.env, step.env),
          workdir: typeof step['working-directory'] === 'string' ? step['working-directory'] : '.',
        });
      }
      if (entry.steps.length > 0 || entry.skipped.length > 0) plan.push(entry);
    }
  }
  return plan;
}

// ----------------------------------------------------- plan: what is affected

/** Repo files a plain command reads, found by following npm scripts (bounded). */
export function stepInputs(command, scripts, depth = 0) {
  if (command.kind === 'node') return [command.file];
  if (command.kind === 'imports') return command.files;
  if (command.kind !== 'npm-run' || depth > 3) return [];
  const text = scripts?.[command.script];
  if (typeof text !== 'string') return [];
  const found = new Set(text.match(FILE_TOKEN) ?? []);
  for (const m of text.matchAll(/\bnpm run ([A-Za-z0-9_:.-]+)/gu))
    for (const f of stepInputs({ kind: 'npm-run', script: m[1] }, scripts, depth + 1)) found.add(f);
  return [...found].map((f) => f.replace(/^\.\//u, ''));
}

/** Does a diff touch what this step runs? Unknown inputs (npx, no file) count as affected. */
export function stepAffected({ workflow, command }, inputs, changed) {
  if (changed === null) return true;
  if (changed.length === 0) return false;
  if (changed.some((f) => f === `.github/workflows/${workflow}` || ROOT_INVARIANT.test(f)))
    return true;
  if (command.kind === 'npx' || inputs.length === 0) return true;
  return inputs.some((input) => {
    const top = input.split('/')[0];
    return input.includes('/')
      ? changed.some((f) => f.startsWith(`${top}/`))
      : changed.includes(input);
  });
}

// ------------------------------------------------------------------ execution

/**
 * actions/checkout leaves a .git behind and several gates call `git ls-files`. Give the export a
 * repository of its own whose index is `tree`, borrowing objects from the real one (read-only
 * alternate), so nothing is ever written to the real repository.
 */
export function attachGit(root, tree, cwd = REPO_ROOT) {
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd });
  const run = (args) =>
    git(
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'user.name=ci-parity',
        '-c',
        'user.email=ci@parity.invalid',
        ...args,
      ],
      {
        cwd: root,
      },
    );
  run(['init', '-q']);
  writeFileSync(
    join(root, '.git', 'objects', 'info', 'alternates'),
    `${join(common, 'objects')}\n`,
  );
  run(['read-tree', tree]);
  run(['update-ref', 'HEAD', run(['commit-tree', tree, '-m', 'ci-parity export'])]);
  run(['update-index', '-q', '--refresh']);
}

export function exportTree(tree, cwd = REPO_ROOT) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-parity-'));
  const root = join(dir, 'checkout');
  mkdirSync(root);
  try {
    git(['archive', '--format=tar', '-o', join(dir, 'tree.tar'), tree], { cwd });
    // Relative paths: GNU tar reads "C:\..." as host:path.
    const result = spawnSync('tar', ['-xf', 'tree.tar', '-C', 'checkout'], {
      cwd: dir,
      stdio: 'pipe',
      windowsHide: true,
    });
    // A tree can hold symlinks a Windows extract cannot create; the files still land, so only an
    // empty checkout is fatal.
    if (result.status !== 0 && readdirSync(root).length === 0)
      throw new Error(`tar failed: ${String(result.stderr ?? '').slice(0, 300)}`);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  rmSync(join(dir, 'tree.tar'), { force: true });
  try {
    attachGit(root, tree, cwd);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return { dir, root };
}

const PASS_THROUGH = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'windir',
  'ComSpec',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'LANG',
];

/** A minimal environment: nothing from the repo's npm run, no NODE_PATH, no tokens. */
export function cleanEnv(extra, source = process.env) {
  const env = {};
  for (const name of PASS_THROUGH) if (source[name] !== undefined) env[name] = source[name];
  return { ...env, CI: 'true', ...extra };
}

function invocation(command) {
  if (command.kind === 'node') return [process.execPath, [command.file, ...command.args], {}];
  if (command.kind === 'npm-run') {
    const args = ['run', command.script];
    if (command.args.length > 0) args.push('--', ...command.args);
    return npmInvocation(args);
  }
  return npmInvocation(['exec', '--yes', '--', command.bin, ...command.args]);
}

function tail(text, lines = TAIL_LINES) {
  return scrub(text)
    .split(/\r?\n/u)
    .filter((l, i, all) => l.trim() !== '' || i < all.length - 1)
    .slice(-lines)
    .join('\n');
}

/** Run one step in the clean checkout. Returns { ok, status, output, timedOut, ms }. */
export function runStep(step, root, env = cleanEnv(step.env)) {
  if (step.command.kind === 'imports') {
    const bare = findBarePackageImports(step.command.files, root);
    return {
      ok: bare.length === 0,
      status: bare.length === 0 ? 0 : 1,
      output: bare
        .map((b) => `${b.pkg} is imported with no install: ${b.chain.join(' -> ')}`)
        .join('\n'),
      timedOut: false,
      ms: 0,
    };
  }
  const [file, args, options] = invocation(step.command);
  const started = Date.now();
  const result = spawnSync(file, args, {
    cwd: join(root, step.workdir),
    env,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER_BYTES,
    timeout: step.timeoutMs,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    ...options,
  });
  const timedOut = result.error?.code === 'ETIMEDOUT';
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}${
    result.error && !timedOut ? `\n${result.error.message}` : ''
  }`;
  return {
    ok: result.status === 0 && !result.error,
    status: result.status,
    output,
    timedOut,
    ms: Date.now() - started,
  };
}

// ----------------------------------------------------------------------- cache

function toolHash() {
  return createHash('sha256')
    .update(normalizeEol(readFileSync(new URL(import.meta.url), 'utf8')))
    .digest('hex')
    .slice(0, 16);
}

function cacheKey(tree, job, step, nodeMajor) {
  return createHash('sha256')
    .update(
      [tree, job.workflow, job.job, step.run, nodeMajor, JSON.stringify(step.env), toolHash()].join(
        '\0',
      ),
    )
    .digest('hex');
}

function readCache(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed?.version === CACHE_VERSION && Array.isArray(parsed.passes) ? parsed.passes : [];
  } catch {
    return [];
  }
}

function writeCache(file, passes) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify({ version: CACHE_VERSION, passes: passes.slice(-CACHE_ENTRIES) }, null, 2)}\n`,
  );
}

// ------------------------------------------------------------------------- run

/**
 * Run the parity gate. Returns { ok, ran, cached, notSelected, failures, skipped, plan }.
 * `mode` is 'all' or 'changed'. Everything outside git/fs is injectable for tests.
 */
export function runCiParity({
  tree,
  mode = 'changed',
  base,
  cwd = REPO_ROOT,
  cacheFile = join(REPO_ROOT, CACHE_REL),
  useCache = true,
  log = (line) => console.log(line),
  exec = runStep,
  exporter = exportTree,
  changed,
} = {}) {
  const treeId = tree ?? git(['rev-parse', '--verify', 'HEAD^{tree}'], { cwd });
  const plan = planJobs({ tree: treeId, cwd });
  const scripts = (() => {
    try {
      return JSON.parse(showAt(treeId, 'package.json', cwd) ?? '{}').scripts ?? {};
    } catch {
      return {};
    }
  })();
  let changedFiles = null;
  if (mode === 'changed') {
    changedFiles = changed ?? changedFilesSince(base ?? resolveBaseOrNull(), treeId, cwd) ?? null;
    if (changedFiles === null) log('ci-parity: no comparison base resolves, so every step is run');
  }

  const passes = useCache ? readCache(cacheFile) : [];
  const known = new Set(passes);
  const skipped = plan.flatMap((j) =>
    j.skipped.map((s) => ({ ...s, job: `${j.workflow}/${j.job}` })),
  );
  const failures = [];
  const result = { ok: true, ran: 0, cached: 0, notSelected: 0, failures, skipped, plan };
  let checkout = null;
  const currentMajor = Number(process.versions.node.split('.')[0]);

  try {
    for (const job of plan) {
      for (const step of job.steps) {
        const where = `${job.workflow} / ${job.job} / ${step.name}`;
        const inputs = stepInputs(step.command, scripts);
        if (
          mode === 'changed' &&
          !stepAffected({ workflow: job.workflow, command: step.command }, inputs, changedFiles)
        ) {
          result.notSelected += 1;
          continue;
        }
        const major = job.nodeMajor ?? currentMajor;
        const key = cacheKey(treeId, job, step, major);
        if (known.has(key)) {
          result.cached += 1;
          log(`ci-parity ${where}: PASS (cached for tree ${treeId.slice(0, 12)})`);
          continue;
        }
        checkout ??= exporter(treeId, cwd);
        if (job.nodeMajor !== null && job.nodeMajor !== currentMajor)
          log(`ci-parity: ${where} wants Node ${job.nodeMajor}, running on Node ${currentMajor}`);
        const run = exec(step, checkout.root);
        result.ran += 1;
        if (run.ok) {
          passes.push(key);
          known.add(key);
          log(`ci-parity ${where}: PASS (${(run.ms / 1000).toFixed(1)}s)`);
          continue;
        }
        result.ok = false;
        const reason = run.timedOut
          ? `timed out after ${Math.round(step.timeoutMs / MS_PER_MINUTE)} minutes`
          : `exit ${run.status}`;
        failures.push({
          workflow: job.workflow,
          job: job.job,
          step: step.name,
          reason,
          tail: tail(run.output),
        });
        log(
          `ci-parity ${where}: FAIL (${reason}) in a clean checkout with no node_modules\n` +
            `--- job ${job.job}, step "${step.name}", last ${TAIL_LINES} lines ---\n${tail(run.output)}`,
        );
      }
    }
  } finally {
    if (checkout) rmSync(checkout.dir, { recursive: true, force: true });
    if (useCache) writeCache(cacheFile, passes);
  }

  if (skipped.length > 0) {
    log(`ci-parity: ${skipped.length} step(s) skipped (not reproducible without CI context):`);
    for (const s of skipped) log(`  - ${s.job}: ${s.step} [${s.reason}]`);
  }
  log(
    `ci-parity: ${result.ok ? 'PASS' : 'FAIL'} - ran ${result.ran}, cached ${result.cached}, ` +
      `not affected ${result.notSelected}, skipped ${skipped.length}`,
  );
  return result;
}

function resolveBaseOrNull() {
  try {
    return resolveDefaultBase({ fetch: false });
  } catch {
    return null;
  }
}

function flag(name) {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : undefined;
}

function main() {
  const has = (name) => process.argv.includes(`--${name}`);
  const tree = flag('tree') ?? (has('staged') ? git(['write-tree']) : undefined);
  if (has('list')) {
    const plan = planJobs({ tree: tree ?? git(['rev-parse', 'HEAD^{tree}']) });
    for (const j of plan) {
      console.log(`${j.workflow} / ${j.job} (node ${j.nodeMajor ?? 'current'})`);
      for (const s of j.steps) console.log(`  run  ${s.name}: ${s.run}`);
      for (const s of j.skipped) console.log(`  skip ${s.step}: ${s.reason}`);
    }
    return true;
  }
  const outcome = runCiParity({
    tree,
    mode: has('all') ? 'all' : 'changed',
    base: flag('base'),
    useCache: !has('no-cache'),
  });
  return outcome.ok;
}

if (isMain(import.meta.url)) {
  try {
    process.exit(main() ? 0 : 1);
  } catch (error) {
    console.error(`ci-parity: ${error.message}`);
    process.exit(1);
  }
}
