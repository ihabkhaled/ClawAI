#!/usr/bin/env node
// Lint parity: the safety net for replacing ESLint with Oxlint. The eslint.config.mjs files stay in
// the tree as the REFERENCE; this tool proves Oxlint says the same thing.
//
//   node tools/lint/parity.mjs [diff|corpus|coverage|all] [--workspace=<name>] [--jobs=<n>] [--out=<file>] [--all-lines] [--reference=<dir>]
//
//   diff      run both linters over each workspace's real src/ and report findings only one of them
//             has, by file, rule and line (and severity changes). The default.
//   corpus    run both over tools/lint/__fixtures__ (at least one violation for every enabled rule)
//             inside a throwaway copy of each workspace, so the real configs apply. Both must flag it.
//   coverage  ESLint only, fast: every rule the ESLint configs enable has a fixture or a written reason.
//   all       coverage, corpus and diff.
//
// Exit 1 on any difference that is not in tools/lint/parity-allowlist.json (each entry has a reason).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

import { ESLint } from 'eslint';

import { discoverWorkspaces, isMain, readJson, repoPath } from '../lib/repo.mjs';

import { findOxlintConfig, runOxlint, spawnCollect, usesTypeAware } from './oxlint/run.mjs';

const ESLINT_BIN = repoPath('node_modules', 'eslint', 'bin', 'eslint.js');
const FIXTURES = repoPath('tools', 'lint', '__fixtures__');
const ALLOWLIST_REL = 'tools/lint/parity-allowlist.json';
const UNTRIGGERABLE_REL = 'tools/lint/__fixtures__/untriggerable.json';

// Where the rules of each family can differ by folder or suffix. Coverage asks ESLint what is on at
// each of these paths in every workspace of the family.
const PROBES = {
  backend: [
    'src/corpus/x.ts',
    ...[
      'service',
      'controller',
      'repository',
      'module',
      'guard',
      'interceptor',
      'filter',
      'pipe',
      'adapter',
      'manager',
      'utility',
      'utilities',
    ].map((kind) => `src/corpus/x.${kind}.ts`),
    'src/corpus/x.spec.ts',
    'src/corpus/x.e2e-spec.ts',
    'test/x.ts',
  ],
  frontend: [
    'src/lib/x.ts',
    'src/enums/x.ts',
    'src/types/x.ts',
    'src/hooks/x.ts',
    'src/stores/x.ts',
    'src/services/x.ts',
    'src/utilities/x.ts',
    'src/components/x.tsx',
    'src/components/ui/x.tsx',
    'src/app/page.tsx',
    'src/x.test.ts',
    'tests/x.test.tsx',
  ],
  packages: ['src/corpus/x.ts', 'src/x.spec.ts'],
};

/** Rules whose options hold several independent bans; each message needs its own fixture. */
const MESSAGE_RULES = new Set(['no-restricted-syntax', 'no-restricted-globals']);

// --eslint-only: prove the fixtures against ESLint alone (the oracle) while an Oxlint config is still being written.
const ESLINT_ONLY = process.argv.includes('--eslint-only');

const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Fixture families that apply to a workspace family: shared packages use the root config, whose main block is the backend one. */
const fixtureFamilies = (family) => (family === 'packages' ? ['backend', 'packages'] : [family]);

export function familyOf(workspace) {
  if (workspace.dir === 'apps/claw-frontend') return 'frontend';
  return workspace.dir.startsWith('packages/') ? 'packages' : 'backend';
}

/** Workspaces the lint ratchet covers, optionally narrowed by --workspace=<name>. */
export function lintableWorkspaces(name) {
  const all = discoverWorkspaces().filter(
    (ws) => ws.pkg.scripts?.lint && existsSync(repoPath(ws.dir, 'src')),
  );
  if (!name) return all;
  const match = all.filter((ws) => ws.name === name || ws.dir.endsWith(`/${name}`));
  if (match.length === 0) throw new Error(`no lintable workspace named ${name}`);
  return match;
}

// ── findings and their comparison ────────────────────────────────────────────

const rel = (abs) => relative(repoPath(), abs).split(sep).join('/');

/** ESLint findings for `targets` in `cwd`, as `{ file, line, column, rule, severity, message }`. */
export async function runEslint({ cwd, targets = ['src/'] }) {
  const { code, stdout, stderr } = await spawnCollect(
    process.execPath,
    [ESLINT_BIN, ...targets, '--format', 'json', '--no-cache'],
    { cwd },
  );
  if (!stdout.trim().startsWith('['))
    throw new Error(`eslint produced no JSON in ${cwd} (exit ${code}): ${stderr.slice(0, 2000)}`);
  const findings = [];
  for (const result of JSON.parse(stdout)) {
    for (const m of result.messages) {
      findings.push({
        file: rel(result.filePath),
        line: m.line ?? 0,
        column: m.column ?? 0,
        rule: m.ruleId ?? '(parse)',
        severity: m.severity,
        message: m.message,
      });
    }
  }
  return findings;
}

/**
 * Compare two finding lists. A difference is one of:
 *   eslint-only / oxlint-only  a finding the other tool does not have for that file, rule and line
 *   severity                   same file, rule and line, but error on one side and warning on the other
 * Findings of the same rule in the same file that both tools have, on different lines, are returned
 * as `moved`: the counts agree (what the ratchet counts) but a tool reports another line.
 */
export function compareFindings(eslint, oxlint) {
  const group = (list) => {
    const map = new Map();
    for (const f of list) {
      const key = `${f.file}\t${f.rule}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(f);
    }
    return map;
  };
  const left = group(eslint);
  const right = group(oxlint);
  const differences = [];
  const moved = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const a = [...(left.get(key) ?? [])].sort((x, y) => x.line - y.line);
    const b = [...(right.get(key) ?? [])].sort((x, y) => x.line - y.line);
    const restA = [];
    for (const f of a) {
      const at = b.findIndex((g) => g.line === f.line);
      if (at < 0) {
        restA.push(f);
        continue;
      }
      const [g] = b.splice(at, 1);
      if (g.severity !== f.severity)
        differences.push({
          kind: 'severity',
          ...f,
          detail: `eslint ${f.severity === 2 ? 'error' : 'warning'}, oxlint ${g.severity === 2 ? 'error' : 'warning'}`,
        });
    }
    const pairs = Math.min(restA.length, b.length);
    for (let i = 0; i < pairs; i += 1)
      moved.push({ ...restA[i], detail: `eslint line ${restA[i].line}, oxlint line ${b[i].line}` });
    for (const f of restA.slice(pairs)) differences.push({ kind: 'eslint-only', ...f });
    for (const f of b.slice(pairs)) differences.push({ kind: 'oxlint-only', ...f });
  }
  const order = (x, y) =>
    (x.file + x.rule + String(x.line).padStart(8, '0')).localeCompare(
      y.file + y.rule + String(y.line).padStart(8, '0'),
    );
  return { differences: differences.sort(order), moved: moved.sort(order) };
}

// ── the allow-list ───────────────────────────────────────────────────────────

export function readAllowlist() {
  const entries = readJson(repoPath(ALLOWLIST_REL))?.entries ?? [];
  for (const entry of entries) {
    if (!entry.rule || !entry.kind || !entry.reason?.trim()) {
      throw new Error(
        `${ALLOWLIST_REL}: every entry needs rule, kind and a reason (${JSON.stringify(entry)})`,
      );
    }
  }
  return entries;
}

function entryMatches(entry, difference, scope) {
  if (entry.rule !== difference.rule || entry.kind !== difference.kind) return false;
  if (entry.scope && entry.scope !== scope) return false;
  if (entry.workspace && entry.workspace !== difference.workspace) return false;
  if (entry.file) {
    if (entry.file.endsWith('*')) return difference.file.startsWith(entry.file.slice(0, -1));
    return difference.file === entry.file;
  }
  return true;
}

/** Split differences into explained (with the entry that explains them) and unexplained. */
export function applyAllowlist(differences, entries, scope) {
  const used = new Set();
  const unexplained = [];
  let explained = 0;
  for (const difference of differences) {
    const entry = entries.find((e) => entryMatches(e, difference, scope));
    if (entry) {
      used.add(entry);
      explained += 1;
    } else {
      unexplained.push(difference);
    }
  }
  return { unexplained, explained, used };
}

// ── the corpus: fixtures and their expectations ──────────────────────────────

const HEADER = /^\/\/ corpus: (?<rule>[^|\n]+?)(?: \| (?<frag>.+))?$/u;

/** Every fixture file: `{ family, path (inside the workspace), expects: [{ rule, frag }], code }`. */
export function loadFixtures() {
  const fixtures = [];
  for (const family of readdirSync(FIXTURES, { withFileTypes: true }).filter((e) =>
    e.isDirectory(),
  )) {
    const root = join(FIXTURES, family.name);
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.fixture')) {
          // A Windows checkout may have CRLF; the headers and the code are written for LF.
          const raw = readFileSync(full, 'utf8').replaceAll('\r\n', '\n');
          const expects = [];
          for (const line of raw.split('\n')) {
            const match = HEADER.exec(line);
            if (!match) break;
            expects.push({ rule: match.groups.rule, frag: match.groups.frag ?? null });
          }
          fixtures.push({
            family: family.name,
            path: relative(root, full)
              .split(sep)
              .join('/')
              .replace(/\.fixture$/u, ''),
            expects,
            code: expandRepeats(raw),
          });
        }
      }
    };
    walk(root);
  }
  return fixtures.sort((a, b) => (a.family + a.path).localeCompare(b.family + b.path));
}

/** `// corpus-repeat N` ... `// corpus-end` repeats the lines between (rules with a size limit need long files). */
export function expandRepeats(code) {
  return code.replace(
    /^[ \t]*\/\/ corpus-repeat (\d+)\n([\s\S]*?)^[ \t]*\/\/ corpus-end\n/gmu,
    (_, n, body) => body.repeat(Number(n)),
  );
}

export function readUntriggerable() {
  return readJson(repoPath(UNTRIGGERABLE_REL))?.rules ?? {};
}

const unitKey = (rule, frag) => (frag ? `${rule} | ${frag}` : rule);

/** The ESLint rules (and, for the message rules, each ban) switched on for one file of a workspace. */
async function enabledUnits(eslint, absFile) {
  const config = await eslint.calculateConfigForFile(absFile);
  const units = new Map();
  if (!config) return units;
  for (const [rule, setting] of Object.entries(config.rules ?? {})) {
    const [level, ...options] = Array.isArray(setting) ? setting : [setting];
    if (level === 0 || level === 'off') continue;
    if (!MESSAGE_RULES.has(rule)) {
      units.set(rule, { rule, messages: null });
      continue;
    }
    const messages = options.map((o) => (typeof o === 'string' ? o : (o.message ?? o.name)));
    const named = options.map((o) => o.name).filter(Boolean);
    units.set(rule, { rule, messages: messages.length > 0 ? messages : named });
  }
  return units;
}

function expectationEnabled(units, { rule, frag }) {
  const unit = units.get(rule);
  if (!unit) return false;
  if (!frag || unit.messages === null) return true;
  return unit.messages.some((m) => m.includes(frag));
}

// ── coverage: no enabled rule without a fixture ──────────────────────────────

/**
 * Every rule (and every ban of no-restricted-syntax / no-restricted-globals) that ESLint turns on
 * somewhere must be exercised by a fixture, or be listed in untriggerable.json with a reason.
 * Returns the human-readable problems; empty means complete.
 */
export async function checkCoverage(workspaces = lintableWorkspaces()) {
  const fixtures = loadFixtures();
  const untriggerable = readUntriggerable();
  const needed = new Map(); // unit key -> where it is enabled
  const exercised = new Set();
  const problems = [];
  for (const ws of workspaces) {
    const family = familyOf(ws);
    const eslint = new ESLint({ cwd: repoPath(ws.dir) });
    const inFamily = fixtures.filter((f) => fixtureFamilies(family).includes(f.family));
    const probes = [...new Set([...PROBES[family], ...inFamily.map((f) => f.path)])];
    for (const probe of probes) {
      const units = await enabledUnits(eslint, repoPath(ws.dir, probe));
      for (const { rule, messages } of units.values()) {
        for (const message of messages ?? [null]) {
          const key = unitKey(rule, message);
          if (!needed.has(key)) needed.set(key, `${ws.name}:${probe}`);
        }
      }
      for (const fixture of inFamily.filter((f) => f.path === probe)) {
        for (const { rule, frag } of fixture.expects) {
          if (!units.has(rule)) continue;
          const { messages } = units.get(rule);
          if (messages === null || !frag) exercised.add(rule);
          else
            for (const message of messages.filter((m) => m.includes(frag)))
              exercised.add(unitKey(rule, message));
        }
      }
    }
  }
  for (const [key, where] of needed) {
    if (exercised.has(key) || untriggerable[key] || untriggerable[key.split(' | ')[0]]) continue;
    problems.push(`no fixture for ${key} (enabled at ${where})`);
  }
  const rulesOf = new Set([...needed.keys()].map((k) => k.split(' | ')[0]));
  for (const key of Object.keys(untriggerable)) {
    if (!needed.has(key) && !rulesOf.has(key))
      problems.push(`untriggerable.json lists ${key}, which no ESLint config enables any more`);
  }
  for (const fixture of fixtures) {
    if (fixture.expects.length > 0 && !fixture.expects.some((e) => rulesOf.has(e.rule))) {
      problems.push(`fixture ${fixture.family}/${fixture.path} expects a rule no config enables`);
    }
  }
  return { problems, fixtures: fixtures.length, units: needed.size };
}

// ── the corpus run ───────────────────────────────────────────────────────────

const SKIP_COPY = /^(?:package(?:-lock)?\.json|\.env.*)$/u;

/** A throwaway sibling of the workspace folder holding its config files and the fixtures. */
export function makeSandbox(ws, fixtures) {
  const dir = repoPath(dirname(ws.dir), `.lint-corpus-${process.pid}-${basename(ws.dir)}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const source = repoPath(ws.dir);
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (
      entry.isFile() &&
      !SKIP_COPY.test(entry.name) &&
      statSync(join(source, entry.name)).size < 512 * 1024
    ) {
      cpSync(join(source, entry.name), join(dir, entry.name));
    }
  }
  if (existsSync(join(source, 'node_modules')))
    symlinkSync(join(source, 'node_modules'), join(dir, 'node_modules'), 'junction');
  for (const fixture of fixtures) {
    const target = join(dir, fixture.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, fixture.code);
  }
  return dir;
}

const has = (findings, file, { rule, frag }) =>
  findings.some((f) => f.file === file && f.rule === rule && (!frag || f.message.includes(frag)));

/** Run the corpus for one workspace. Returns `{ checked, differences, skipped }`. */
export async function corpusForWorkspace(ws, allFixtures, untriggerable) {
  const family = familyOf(ws);
  const fixtures = allFixtures.filter((f) => fixtureFamilies(family).includes(f.family));
  const eslintApi = new ESLint({ cwd: repoPath(ws.dir) });
  const plan = [];
  for (const fixture of fixtures) {
    const units = await enabledUnits(eslintApi, repoPath(ws.dir, fixture.path));
    for (const expect of fixture.expects.filter((e) => expectationEnabled(units, e)))
      plan.push({ fixture, expect });
  }
  const sandbox = makeSandbox(ws, fixtures);
  try {
    const sandboxRel = rel(sandbox);
    const run = (name, fn) =>
      fn().catch((error) => {
        throw new Error(`${name} failed in ${ws.name}: ${error.message}`);
      });
    const [eslintFindings, oxFindings] = await Promise.all([
      run('eslint', () => runEslint({ cwd: sandbox })),
      ESLINT_ONLY
        ? Promise.resolve(null)
        : run(
            'oxlint',
            async () =>
              (
                await runOxlint({
                  cwd: sandbox,
                  config: findOxlintConfig(sandbox) ?? undefined,
                  typeAware: usesTypeAware(repoPath(ws.dir)),
                })
              ).diagnostics,
          ),
    ]);
    const differences = [];
    for (const { fixture, expect } of plan) {
      const file = `${sandboxRel}/${fixture.path}`;
      const e = has(eslintFindings, file, expect);
      const o = oxFindings === null ? e : has(oxFindings, file, expect);
      const key = unitKey(expect.rule, expect.frag);
      const reason = untriggerable[key] ?? untriggerable[expect.rule];
      const base = {
        file: `${ws.dir}/${fixture.path}`,
        line: 0,
        rule: expect.rule,
        workspace: ws.name,
        message: expect.frag ?? '',
      };
      if (reason) {
        if (e || o)
          differences.push({
            ...base,
            kind: 'now-triggerable',
            detail: `listed as untriggerable but ${e ? 'ESLint' : 'Oxlint'} flags it`,
          });
        continue;
      }
      if (e && o) continue;
      if (e)
        differences.push({
          ...base,
          kind: 'oxlint-miss',
          detail: 'ESLint flags the fixture, Oxlint does not',
        });
      else if (o)
        differences.push({
          ...base,
          kind: 'eslint-miss',
          detail: 'Oxlint flags the fixture, ESLint does not',
        });
      else
        differences.push({
          ...base,
          kind: 'neither-flags',
          detail:
            'neither linter flags the fixture: fix the fixture or list the rule in untriggerable.json',
        });
    }
    return {
      checked: plan.length,
      differences,
      eslint: eslintFindings.length,
      oxlint: oxFindings?.length ?? 0,
    };
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

// ── driving it ───────────────────────────────────────────────────────────────

async function pool(items, size, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, size) }, worker));
  return results;
}

function printDifferences(title, list, limit) {
  if (list.length === 0) return;
  console.log(`  ${title} (${list.length})`);
  for (const d of list.slice(0, limit)) {
    console.log(
      `    ${d.kind.padEnd(11)} ${d.file}${d.line ? `:${d.line}` : ''} ${d.rule}${d.detail ? ` — ${d.detail}` : ''}`,
    );
  }
  if (list.length > limit)
    console.log(`    … ${list.length - limit} more (use --out=<file> for all)`);
}

/**
 * ESLint is the slow side of a diff (minutes for a big workspace). With --reference=<dir> its findings
 * are kept there per workspace and reused on the next run; delete the folder to take a fresh reference.
 */
async function referenceFindings(ws, cwd) {
  const dir = flag('reference');
  const file = dir ? join(dir, `${ws.dir.replaceAll('/', '__')}.eslint.json`) : null;
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const findings = await runEslint({ cwd });
  if (file) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(findings));
  }
  return findings;
}

async function diffWorkspace(ws) {
  const cwd = repoPath(ws.dir);
  const [eslint, oxlint] = await Promise.all([
    referenceFindings(ws, cwd),
    runOxlint({ cwd, config: findOxlintConfig(cwd) ?? undefined }).then((r) => r.diagnostics),
  ]);
  const { differences, moved } = compareFindings(eslint, oxlint);
  return {
    eslint: eslint.length,
    oxlint: oxlint.length,
    differences: differences.map((d) => ({ ...d, workspace: ws.name })),
    moved,
  };
}

async function main() {
  const command = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'diff';
  if (!['diff', 'corpus', 'coverage', 'all'].includes(command)) {
    console.error(
      'usage: parity.mjs [diff|corpus|coverage|all] [--workspace=<name>] [--jobs=<n>] [--out=<file>] [--all-lines]',
    );
    process.exit(2);
  }
  const only = flag('workspace');
  const workspaces = lintableWorkspaces(only);
  const jobs = Number(flag('jobs') ?? 1);
  const limit = process.argv.includes('--all-lines') ? Infinity : 25;
  const allowlist = readAllowlist();
  const report = { coverage: null, corpus: [], diff: [] };
  let failed = false;
  const usedEntries = new Set();

  if (command === 'coverage' || command === 'all') {
    const coverage = await checkCoverage(only ? lintableWorkspaces() : workspaces);
    report.coverage = coverage;
    console.log(
      `coverage: ${coverage.fixtures} fixtures, ${coverage.units} enabled rules/bans, ${coverage.problems.length} problem(s)`,
    );
    for (const problem of coverage.problems) console.log(`  ✖ ${problem}`);
    failed ||= coverage.problems.length > 0;
  }

  for (const scope of ['corpus', 'diff']) {
    if (command !== scope && command !== 'all') continue;
    const fixtures = scope === 'corpus' ? loadFixtures() : [];
    const untriggerable = readUntriggerable();
    // Each workspace is reported as soon as it finishes, and one that cannot be run is a failure of
    // its own, so a long run never loses what it already learned.
    await pool(workspaces, jobs, async (ws) => {
      const started = Date.now();
      let result;
      try {
        result =
          scope === 'corpus'
            ? await corpusForWorkspace(ws, fixtures, untriggerable)
            : await diffWorkspace(ws);
      } catch (error) {
        console.log(
          `${scope} ${ws.name}: could not run — ${String(error.message).split('\n').slice(0, 6).join(' | ').slice(0, 600)}`,
        );
        report[scope].push({ workspace: ws.name, error: error.message });
        failed = true;
        return;
      }
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const { unexplained, explained, used } = applyAllowlist(result.differences, allowlist, scope);
      for (const entry of used) usedEntries.add(entry);
      const counts =
        scope === 'corpus'
          ? `${result.checked} fixture expectation(s)`
          : `eslint ${result.eslint}, oxlint ${result.oxlint}`;
      console.log(
        `${scope} ${ws.name}: ${counts}; ${unexplained.length} unexplained, ${explained} explained difference(s) [${seconds}s]`,
      );
      printDifferences('differences', unexplained, limit);
      if (scope === 'diff' && result.moved.length > 0) {
        console.log(
          `  note: ${result.moved.length} finding(s) on a different line in each tool (same file and rule; counts agree)`,
        );
        if (process.argv.includes('--all-lines'))
          printDifferences(
            'moved',
            result.moved.map((m) => ({ kind: 'moved', ...m })),
            limit,
          );
      }
      report[scope].push({
        workspace: ws.name,
        ...result,
        differences: undefined,
        unexplained,
        explained,
      });
      failed ||=
        unexplained.length > 0 ||
        (scope === 'diff' && process.argv.includes('--strict-lines') && result.moved.length > 0);
    });
  }

  if (!only && command === 'all') {
    for (const entry of allowlist.filter((e) => !usedEntries.has(e))) {
      console.log(
        `  ✖ allow-list entry matches nothing any more: ${entry.rule} (${entry.kind}) — remove it`,
      );
      failed = true;
    }
  }
  const out = flag('out');
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(failed ? 'lint parity FAILED' : 'lint parity OK');
  if (failed) process.exit(1);
}

if (isMain(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(2);
  });
}
