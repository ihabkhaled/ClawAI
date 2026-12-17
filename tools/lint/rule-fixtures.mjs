#!/usr/bin/env node
// Proof that every lint rule we switch on really reports something.
//
//   node tools/lint/rule-fixtures.mjs [--workspace=<name>] [--jobs=<n>]
//
// tools/lint/__fixtures__ holds at least one violation for every enabled rule. Two checks run:
//
//   coverage  every rule (and every ban of no-restricted-syntax / no-restricted-globals) an Oxlint config
//             switches on has a fixture, or a written reason in untriggerable.json.
//   run       Oxlint, with each workspace's real config, flags every fixture that config should flag.
//
// So a renamed rule, a broken plugin, a config that silently stops matching or an Oxlint upgrade that
// drops a rule fails here instead of quietly checking less. Workspaces with the same config run once.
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

import { discoverWorkspaces, isMain, readJson, repoPath } from '../lib/repo.mjs';

import { enabledRules, loadOxlintConfig } from './oxlint/resolve-config.mjs';
import { findOxlintConfig, runOxlint, usesTypeAware } from './oxlint/run.mjs';

const FIXTURES = repoPath('tools', 'lint', '__fixtures__');
const UNTRIGGERABLE_REL = 'tools/lint/__fixtures__/untriggerable.json';
const DEFAULT_JOBS = 4;

// Where the rules of each family can differ by folder or suffix.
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

/** Fixture families of a workspace family: the shared packages also use the backend fixtures. */
const fixtureFamilies = (family) => (family === 'packages' ? ['backend', 'packages'] : [family]);

export function familyOf(workspace) {
  if (workspace.dir === 'apps/claw-frontend') return 'frontend';
  return workspace.dir.startsWith('packages/') ? 'packages' : 'backend';
}

/** Workspaces the lint gates cover, optionally narrowed to one name. */
export function lintableWorkspaces(name) {
  const all = discoverWorkspaces().filter(
    (ws) => ws.pkg.scripts?.lint && existsSync(repoPath(ws.dir, 'src')),
  );
  if (!name) return all;
  const match = all.filter((ws) => ws.name === name || ws.dir.endsWith(`/${name}`));
  if (match.length === 0) throw new Error(`no lintable workspace named ${name}`);
  return match;
}

// ── the fixtures and their expectations ──────────────────────────────────────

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

/** The messages of a rule that holds several bans; null for every other rule. */
function messagesOf(rule, options) {
  if (!MESSAGE_RULES.has(rule)) return null;
  return options.map((o) => (typeof o === 'string' ? o : (o.message ?? o.name)));
}

/** Whether the rules on at a fixture's path should flag what the fixture expects. */
export function isExpected(rules, { rule, frag }) {
  if (!rules.has(rule)) return false;
  const messages = messagesOf(rule, rules.get(rule));
  return !frag || messages === null || messages.some((m) => m.includes(frag));
}

/** One entry per different lint set-up: workspaces that share config, type-awareness and family run once. */
export async function lintSetups(workspaces = lintableWorkspaces()) {
  const setups = new Map();
  for (const workspace of workspaces) {
    const config = await loadOxlintConfig(repoPath(workspace.dir));
    const family = familyOf(workspace);
    const typeAware = usesTypeAware(repoPath(workspace.dir));
    const key = JSON.stringify([family, typeAware, config]);
    if (!setups.has(key)) setups.set(key, { workspace, family, typeAware, config, names: [] });
    setups.get(key).names.push(workspace.name);
  }
  return [...setups.values()];
}

// ── coverage: no enabled rule without a fixture ──────────────────────────────

/** Returns the readable problems (empty means complete) and what was counted. */
export async function checkCoverage(setups) {
  const fixtures = loadFixtures();
  const untriggerable = readUntriggerable();
  const needed = new Map(); // unit key -> where it is enabled
  const exercised = new Set();
  const problems = [];
  for (const { workspace, family, config } of setups) {
    const inFamily = fixtures.filter((f) => fixtureFamilies(family).includes(f.family));
    for (const probe of new Set([...PROBES[family], ...inFamily.map((f) => f.path)])) {
      const rules = enabledRules(config, probe);
      for (const [rule, options] of rules) {
        for (const message of messagesOf(rule, options) ?? [null]) {
          const key = unitKey(rule, message);
          if (!needed.has(key)) needed.set(key, `${workspace.name}:${probe}`);
        }
      }
      for (const { expects } of inFamily.filter((f) => f.path === probe)) {
        for (const { rule, frag } of expects.filter((e) => rules.has(e.rule))) {
          const messages = messagesOf(rule, rules.get(rule));
          if (messages === null || !frag) exercised.add(rule);
          else
            for (const message of messages.filter((m) => m.includes(frag)))
              exercised.add(unitKey(rule, message));
        }
      }
    }
  }
  const neededRules = new Set([...needed.keys()].map((k) => k.split(' | ')[0]));
  for (const [key, where] of needed) {
    if (exercised.has(key) || untriggerable[key] || untriggerable[key.split(' | ')[0]]) continue;
    problems.push(`no fixture for ${key} (enabled at ${where})`);
  }
  for (const key of Object.keys(untriggerable)) {
    if (!needed.has(key) && !neededRules.has(key))
      problems.push(`untriggerable.json lists ${key}, which no Oxlint config enables`);
  }
  for (const fixture of fixtures) {
    if (fixture.expects.length > 0 && !fixture.expects.some((e) => neededRules.has(e.rule)))
      problems.push(`fixture ${fixture.family}/${fixture.path} expects a rule no config enables`);
  }
  return { problems, fixtures: fixtures.length, units: [...needed.keys()].sort() };
}

// ── the run: Oxlint flags what it should ─────────────────────────────────────

const SKIP_COPY = /^(?:package(?:-lock)?\.json|\.env.*)$/u;

/**
 * A throwaway folder holding the workspace's config files and the fixtures: as deep as a real workspace (the
 * configs import ../../tools), but outside apps/ and packages/, which other tests walk while this one runs.
 * Git ignores it, and Oxlint skips what git ignores, so the run below passes --no-ignore=vcs. Without it
 * nothing is linted.
 */
export function makeSandbox(workspace, fixtures) {
  const dir = repoPath('.lint-corpus', `${process.pid}-${basename(workspace.dir)}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const source = repoPath(workspace.dir);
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

/** Run the fixtures of one set-up. Returns how many expectations were checked and the readable problems. */
export async function runFixtures({ workspace, family, typeAware, config }) {
  const fixtures = loadFixtures().filter((f) => fixtureFamilies(family).includes(f.family));
  const untriggerable = readUntriggerable();
  const sandbox = makeSandbox(workspace, fixtures);
  try {
    const { diagnostics } = await runOxlint({
      cwd: sandbox,
      config: findOxlintConfig(sandbox) ?? undefined,
      args: ['--no-ignore=vcs'],
      typeAware,
    });
    const prefix = relative(repoPath(), sandbox).split(sep).join('/');
    const problems = [];
    let checked = 0;
    for (const { path, expects } of fixtures) {
      const rules = enabledRules(config, path);
      for (const expect of expects.filter((e) => isExpected(rules, e))) {
        checked += 1;
        const { rule, frag } = expect;
        const flagged = diagnostics.some(
          (d) =>
            d.file === `${prefix}/${path}` &&
            d.rule === rule &&
            (!frag || d.message.includes(frag)),
        );
        const known = untriggerable[unitKey(rule, frag)] ?? untriggerable[rule];
        if (known && flagged)
          problems.push(`${path}: ${rule} is listed as untriggerable but fires`);
        if (!known && !flagged)
          problems.push(`${path}: Oxlint does not report ${unitKey(rule, frag)}`);
      }
    }
    return { checked, problems };
  } finally {
    // The junction goes first: a recursive delete must never follow it into the real node_modules.
    rmSync(join(sandbox, 'node_modules'), { force: true });
    rmSync(sandbox, { recursive: true, force: true });
  }
}

/** Run `task` over `items`, at most `size` at a time; results keep the order of `items`. */
export async function mapLimit(items, size, task) {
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

const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function main() {
  const all = await lintSetups();
  const coverage = await checkCoverage(all);
  console.log(
    `coverage: ${coverage.fixtures} fixtures, ${coverage.units.length} enabled rules/bans, ${coverage.problems.length} problem(s)`,
  );
  for (const problem of coverage.problems) console.error(`  ✖ ${problem}`);

  const setups = flag('workspace') ? await lintSetups(lintableWorkspaces(flag('workspace'))) : all;
  const results = await mapLimit(setups, Number(flag('jobs') ?? DEFAULT_JOBS), runFixtures);
  for (const [index, { checked, problems }] of results.entries()) {
    console.log(
      `${setups[index].names.join(', ')}: ${checked} expectation(s), ${problems.length} missed`,
    );
    for (const problem of problems) console.error(`  ✖ ${problem}`);
  }
  const failed = coverage.problems.length > 0 || results.some((r) => r.problems.length > 0);
  console.log(failed ? 'lint rule fixtures FAILED' : 'lint rule fixtures OK');
  if (failed) process.exit(1);
}

if (isMain(import.meta.url)) await main();
