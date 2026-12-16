#!/usr/bin/env node
// Lint warning ratchet (Oxlint). Errors always fail. Warnings are held to a committed
// per-file, per-rule baseline (tools/lint/warnings-baseline.json): any count
// above the baseline fails, so the existing backlog never blocks a change but
// nothing new can join it. The baseline itself may only shrink.
//
//   node tools/lint/ratchet.mjs check --workspace=<name>     (one workspace)
//   node tools/lint/ratchet.mjs check-baseline --base=<ref>  (CI: baseline never grows)
//   node tools/lint/ratchet.mjs baseline [--workspace=<name>] [--bootstrap]
//
// lint-staged already enforces --max-warnings 0 on every file a commit
// touches, so in practice the baseline only shrinks as files are edited.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';

import { stableStringify } from '../lib/fact.mjs';
import { discoverWorkspaces, isMain, readJson, repoPath } from '../lib/repo.mjs';

import { findOxlintConfig, runOxlint, runOxlintSync } from './oxlint/run.mjs';

const BASELINE_REL = 'tools/lint/warnings-baseline.json';
const ALLOWLIST_REL = 'tools/lint/parity-allowlist.json';
const DEFAULT_JOBS = 3;

/**
 * `{ errors: [...], warnings: { file -> { rule -> count } } }` for one workspace.
 * Rule ids are ESLint's (the baseline speaks them): oxlint/rule-ids.mjs maps Oxlint's back.
 */
export function lintWorkspace(workspace) {
  const cwd = repoPath(workspace.dir);
  const { diagnostics } = runOxlintSync({ cwd, config: findOxlintConfig(cwd) ?? undefined });
  return summarise(toResults(diagnostics));
}

/** The same, without blocking, so several workspaces can be linted at once. */
async function lintWorkspaceAsync(workspace) {
  const cwd = repoPath(workspace.dir);
  const { diagnostics } = await runOxlint({ cwd, config: findOxlintConfig(cwd) ?? undefined });
  return summarise(toResults(diagnostics));
}

/** Lint `workspaces` with at most `jobs` Oxlint runs at a time; results come back in workspace order. */
async function lintWorkspaces(workspaces, jobs) {
  const results = new Array(workspaces.length);
  let next = 0;
  const worker = async () => {
    while (next < workspaces.length) {
      const index = next;
      next += 1;
      results[index] = await lintWorkspaceAsync(workspaces[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, workspaces.length)) }, worker));
  return results;
}

/** Oxlint findings in the shape of ESLint's JSON results, so one `summarise` serves both. */
function toResults(findings) {
  const byFile = new Map();
  for (const f of findings) {
    if (!byFile.has(f.file)) byFile.set(f.file, { filePath: repoPath(f.file), messages: [] });
    byFile
      .get(f.file)
      .messages.push({
        ruleId: f.rule === '(parse)' ? null : f.rule,
        severity: f.severity,
        line: f.line,
        column: f.column,
        message: f.message,
      });
  }
  return [...byFile.values()];
}

/** Reduce lint results (ESLint's JSON shape) to errors and per-file, per-rule warning counts. */
export function summarise(results) {
  const errors = [];
  const warnings = {};
  for (const result of results) {
    const file = relative(repoPath(), result.filePath).split('\\').join('/');
    for (const message of result.messages) {
      const rule = message.ruleId ?? '(parse)';
      if (message.severity === 2) {
        errors.push(`${file}:${message.line}:${message.column} ${rule} ${message.message}`);
        continue;
      }
      warnings[file] ??= {};
      warnings[file][rule] = (warnings[file][rule] ?? 0) + 1;
    }
  }
  return { errors, warnings };
}

/** Warnings above the baseline, as readable lines. */
export function excessWarnings(current, baseline) {
  const excess = [];
  for (const [file, rules] of Object.entries(current)) {
    for (const [rule, count] of Object.entries(rules)) {
      const allowed = baseline[file]?.[rule] ?? 0;
      if (count > allowed) excess.push(`${file}: ${rule} ${count} (baseline ${allowed})`);
    }
  }
  return excess.sort();
}

function readBaseline() {
  return readJson(repoPath(BASELINE_REL))?.warnings ?? {};
}

/**
 * Warnings only Oxlint's engine reports (ESLint never did), reviewed one by one in the parity
 * allow-list. They are kept apart from the baseline on purpose: the baseline may only shrink.
 * `{ file -> { rule -> count } }`
 */
export function engineDifferences(entries) {
  const known = {};
  for (const { kind, file, rule } of entries) {
    if (kind !== 'oxlint-only') continue;
    known[file] ??= {};
    known[file][rule] = (known[file][rule] ?? 0) + 1;
  }
  return known;
}

/** Warning counts without the reviewed engine differences. */
export function withoutEngineDifferences(warnings, known) {
  const kept = {};
  for (const [file, rules] of Object.entries(warnings)) {
    for (const [rule, count] of Object.entries(rules)) {
      const rest = count - (known[file]?.[rule] ?? 0);
      if (rest <= 0) continue;
      kept[file] ??= {};
      kept[file][rule] = rest;
    }
  }
  return kept;
}

function readEngineDifferences() {
  return engineDifferences(readJson(repoPath(ALLOWLIST_REL))?.entries ?? []);
}

function writeBaseline(warnings) {
  writeFileSync(repoPath(BASELINE_REL), stableStringify({ warnings }));
}

function workspaceFiles(workspace, baseline) {
  return Object.keys(baseline).filter((file) => file.startsWith(`${workspace.dir}/`));
}

function flag(name) {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function selectedWorkspaces() {
  const name = flag('workspace');
  const all = discoverWorkspaces().filter((ws) => ws.pkg.scripts?.lint);
  if (!name) return all;
  const match = all.filter((ws) => ws.name === name);
  if (match.length === 0) throw new Error(`no lintable workspace named ${name}`);
  return match;
}

async function check() {
  const baseline = readBaseline();
  const known = readEngineDifferences();
  let failed = false;
  const workspaces = selectedWorkspaces();
  // One Oxlint run cannot span workspaces (each is its own type-aware root), so a whole-repo check
  // overlaps a few runs instead. --jobs=1 restores one at a time.
  const jobs = Number(flag('jobs') ?? (workspaces.length > 1 ? DEFAULT_JOBS : 1));
  const linted = await lintWorkspaces(workspaces, jobs);
  for (const [index, workspace] of workspaces.entries()) {
    const { errors, warnings: reported } = linted[index];
    const warnings = withoutEngineDifferences(reported, known);
    const excess = excessWarnings(warnings, baseline);
    const sum = (counts) =>
      Object.values(counts)
        .flatMap(Object.values)
        .reduce((n, c) => n + c, 0);
    const total = sum(warnings);
    const differences = sum(reported) - total;
    console.log(
      `${workspace.name}: ${errors.length} error(s), ${total} warning(s) within baseline`,
    );
    if (differences > 0)
      console.log(
        `  ℹ ${differences} warning(s) only Oxlint reports, reviewed in ${ALLOWLIST_REL}`,
      );
    for (const error of errors) console.error(`  ✖ ${error}`);
    for (const line of excess) console.error(`  ✖ new warning above baseline — ${line}`);
    // Baseline entries the workspace no longer needs: the backlog shrank.
    const recorded = Object.fromEntries(
      workspaceFiles(workspace, baseline).map((file) => [file, baseline[file]]),
    );
    const shrunk = excessWarnings(recorded, warnings).length;
    if (shrunk > 0) {
      console.log(
        `  ↓ ${shrunk} baseline entr(ies) now above the real count — run \`npm run lint:baseline\` to lock it in`,
      );
    }
    failed ||= errors.length > 0 || excess.length > 0;
  }
  if (failed) process.exit(1);
}

function checkBaseline(ref) {
  let previous = {};
  try {
    previous =
      JSON.parse(
        execFileSync('git', ['show', `${ref}:${BASELINE_REL}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      ).warnings ?? {};
  } catch {
    // The baseline does not exist on the base yet (the change introducing it).
    console.log(`lint baseline: none at ${ref}; nothing to compare`);
    return;
  }
  const growth = excessWarnings(readBaseline(), previous);
  if (growth.length > 0) {
    console.error(`lint baseline FAILED — it grew against ${ref}:`);
    for (const line of growth) console.error(`  ✖ ${line}`);
    process.exit(1);
  }
  console.log(`lint baseline OK — no entry grew against ${ref}`);
}

function baseline(bootstrap) {
  const existing = readBaseline();
  const next = { ...existing };
  let refused = 0;
  for (const workspace of selectedWorkspaces()) {
    for (const file of workspaceFiles(workspace, existing)) delete next[file];
    const warnings = withoutEngineDifferences(
      lintWorkspace(workspace).warnings,
      readEngineDifferences(),
    );
    for (const [file, rules] of Object.entries(warnings)) {
      for (const [rule, count] of Object.entries(rules)) {
        const allowed = existing[file]?.[rule];
        if (!bootstrap && (allowed === undefined || count > allowed)) {
          console.error(
            `  ✖ refusing to add ${file}: ${rule} ${count} (baseline ${allowed ?? 0}) — fix it`,
          );
          refused += 1;
          continue;
        }
        next[file] ??= {};
        next[file][rule] = count;
      }
    }
    console.log(`${workspace.name}: baseline refreshed`);
  }
  if (refused > 0) process.exit(1);
  writeBaseline(next);
}

async function main() {
  const [command = 'check'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (command === 'check') return await check();
  if (command === 'check-baseline') return checkBaseline(flag('base') ?? 'origin/main');
  if (command === 'baseline') return baseline(process.argv.includes('--bootstrap'));
  console.error(
    'usage: ratchet.mjs <check|check-baseline|baseline> [--workspace=<name>] [--base=<ref>] [--jobs=<n>]',
  );
  process.exit(2);
}

if (isMain(import.meta.url)) await main();
