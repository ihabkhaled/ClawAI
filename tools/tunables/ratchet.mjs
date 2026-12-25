#!/usr/bin/env node
// Tunables ratchet. Business and operational numbers (limits, timeouts, TTLs,
// quotas, ...) must be DB-backed registry settings, not constants. A numeric
// constant whose name says it is tunable fails the commit unless it is
//   - frozen in tools/tunables/baseline/<workspace>.json at its current value, or
//   - carrying `// invariant(<category>): <why>` (a real reason it can never change).
//
//   node tools/tunables/ratchet.mjs check [--staged]       full tree, or the staged files only
//   node tools/tunables/ratchet.mjs bootstrap              the ONLY way to add baseline entries
//   node tools/tunables/ratchet.mjs check-baseline --base=<ref>   CI: the baseline never grows
//   node tools/tunables/ratchet.mjs explain <path>         every finding in one file, with reasons
//
// Baseline entries are pruned (never added) by tools/gates/autosync.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cmp, stableStringify } from '../lib/fact.mjs';
import { GIT_MAX_BUFFER_BYTES } from '../lib/git.mjs';
import { isMain, REPO_ROOT } from '../lib/repo.mjs';
import {
  analyzeText,
  classify,
  CONFIG,
  evaluate,
  freezable,
  isCandidatePath,
  mayHoldTunable,
  noteKeys,
  tokenize,
  workspaceOf,
} from './lib.mjs';

export const BASELINE_DIR_REL = 'tools/tunables/baseline';
const SCHEMA_VERSION = 1;

// ------------------------------------------------------------------- git IO

function git(root, args, input) {
  const raw = input !== undefined;
  const out = execFileSync('git', args, {
    cwd: root,
    ...(raw ? {} : { encoding: 'utf8' }),
    input,
    maxBuffer: GIT_MAX_BUFFER_BYTES,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return out;
}

const nulList = (text) => text.split('\0').filter(Boolean);

export function trackedCandidates(root = REPO_ROOT) {
  return nulList(git(root, ['ls-files', '-z']))
    .filter((p) => isCandidatePath(p))
    .sort(cmp);
}

export function stagedCandidates(root = REPO_ROOT) {
  return nulList(git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']))
    .filter((p) => isCandidatePath(p))
    .sort(cmp);
}

/** Contents of git objects (`:path` index, `HEAD:path`, `ref:path`) in one process; null when absent. */
export function readObjects(root, refs) {
  const result = new Map();
  if (refs.length === 0) return result;
  const out = git(root, ['cat-file', '--batch'], `${refs.join('\n')}\n`);
  let offset = 0;
  for (const ref of refs) {
    const end = out.indexOf(0x0a, offset);
    const header = out.toString('utf8', offset, end);
    offset = end + 1;
    if (header.endsWith(' missing')) {
      result.set(ref, null);
      continue;
    }
    const size = Number(header.split(' ')[2]);
    result.set(ref, out.toString('utf8', offset, offset + size));
    offset += size + 1;
  }
  return result;
}

// ----------------------------------------------------------------- baselines

export const baselineDir = (root = REPO_ROOT) => join(root, BASELINE_DIR_REL);
const baselinePath = (root, workspace) => join(baselineDir(root), `${workspace}.json`);

export function readBaselines(root = REPO_ROOT) {
  const dir = baselineDir(root);
  const byWorkspace = new Map();
  if (!existsSync(dir)) return byWorkspace;
  for (const file of readdirSync(dir).sort(cmp)) {
    if (!file.endsWith('.json')) continue;
    const document = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    byWorkspace.set(file.slice(0, -5), document.entries ?? {});
  }
  return byWorkspace;
}

export function baselineDocument(entries) {
  return stableStringify({
    entries,
    generatedBy: 'node tools/tunables/ratchet.mjs bootstrap',
    instructions:
      'Frozen legacy numeric constants. Never edit by hand: autosync prunes entries whose constant is gone; only bootstrap adds.',
    schemaVersion: SCHEMA_VERSION,
  });
}

function writeBaselines(root, byWorkspace) {
  const dir = baselineDir(root);
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.json')) rmSync(join(dir, file));
  }
  for (const [workspace, entries] of [...byWorkspace].sort((a, b) => cmp(a[0], b[0]))) {
    if (Object.keys(entries).length > 0) {
      writeFileSync(baselinePath(root, workspace), baselineDocument(entries));
    }
  }
}

const baselineLookup = (byWorkspace) => (path) => byWorkspace.get(workspaceOf(path)) ?? {};

// ------------------------------------------------------------------- scanning

function scanWorkingTree(root, paths) {
  const results = [];
  for (const path of paths) {
    let text;
    try {
      text = readFileSync(join(root, path), 'utf8');
    } catch {
      continue; // listed in the index but deleted in the working tree
    }
    if (!mayHoldTunable(text)) continue;
    results.push({ path, findings: analyzeText(path, text) });
  }
  return results;
}

// --------------------------------------------------------------------- check

function printResult({ counts, failures }, label, extra = '') {
  if (failures.length === 0) {
    console.log(
      `tunables:check OK (${label}) - ${counts.legacy} frozen legacy, ${counts.noted} with an invariant note, ${counts.exempt} exempt; no new tunable constant.${extra}`,
    );
    return true;
  }
  console.error(
    `tunables:check FAILED (${label}) - ${failures.length} numeric constant(s) look tunable and are neither a registry setting, frozen, nor noted:`,
  );
  for (const { message } of failures.slice(0, 60)) console.error(`  ${message}`);
  if (failures.length > 60) console.error(`  ...and ${failures.length - 60} more`);
  return false;
}

/** Full-tree check. Returns { ok, ...evaluation }. */
export function checkFull(root = REPO_ROOT, { quiet = false } = {}) {
  const scanned = scanWorkingTree(root, trackedCandidates(root));
  const evaluation = evaluate(scanned, baselineLookup(readBaselines(root)));
  const ok = quiet ? evaluation.failures.length === 0 : printResult(evaluation, 'full tree');
  return { ok, ...evaluation };
}

/** Staged-files check: judges the INDEX versions, counts the new invariant notes. */
export function checkStaged(root = REPO_ROOT, { quiet = false } = {}) {
  const paths = stagedCandidates(root);
  const refs = paths.flatMap((p) => [`:${p}`, `HEAD:${p}`]);
  const blobs = readObjects(root, refs);
  const scanned = [];
  const newNotes = [];
  for (const path of paths) {
    const text = blobs.get(`:${path}`);
    if (text === null || !mayHoldTunable(text)) continue;
    const findings = analyzeText(path, text);
    scanned.push({ path, findings });
    const mine = noteKeys(findings);
    if (mine.size === 0) continue;
    const headText = blobs.get(`HEAD:${path}`);
    const before = headText === null ? new Map() : noteKeys(analyzeText(path, headText));
    for (const [key, category] of mine) if (!before.has(key)) newNotes.push({ key, category });
  }
  const evaluation = evaluate(scanned, baselineLookup(readBaselines(root)));
  const byCategory = {};
  for (const { category } of newNotes) byCategory[category] = (byCategory[category] ?? 0) + 1;
  const detail = Object.entries(byCategory)
    .sort((a, b) => cmp(a[0], b[0]))
    .map(([category, count]) => `${category}:${count}`)
    .join(', ');
  const extra = ` New invariant notes in this change: ${newNotes.length}${detail ? ` (${detail})` : ''}.`;
  const ok = quiet
    ? evaluation.failures.length === 0
    : printResult(evaluation, `${paths.length} staged file(s)`, extra);
  return { ok, newInvariants: newNotes.length, ...evaluation };
}

/** Pre-commit entry point (tools/gates/pre-commit.mjs): checkStagedTunables(). */
export function checkStagedTunables(root = REPO_ROOT) {
  return checkStaged(root).ok;
}

// ------------------------------------------------------------------ bootstrap

/** The baseline a bootstrap would write: workspace -> { key: value }. Deterministic. */
export function buildBaseline(scanned) {
  const byWorkspace = new Map();
  for (const { path, findings } of [...scanned].sort((a, b) => cmp(a.path, b.path))) {
    for (const finding of freezable(findings)) {
      const workspace = workspaceOf(path);
      if (!byWorkspace.has(workspace)) byWorkspace.set(workspace, {});
      byWorkspace.get(workspace)[finding.key] = finding.value;
    }
  }
  return byWorkspace;
}

/** Size report for the lead: frozen entries by workspace, by token, and what is exempt or noted. */
export function summarise(scanned) {
  const all = scanned.flatMap(({ findings }) => findings);
  const byWorkspace = {};
  const byToken = {};
  const exemptByReason = {};
  for (const { path, findings } of scanned) {
    for (const finding of findings) {
      if (classify(finding, {}) === 'exempt') {
        const reason = finding.exempt.replace(/name contains .*/u, 'name contains an exempt token');
        exemptByReason[reason] = (exemptByReason[reason] ?? 0) + 1;
      }
    }
    for (const finding of freezable(findings)) {
      const workspace = workspaceOf(path);
      byWorkspace[workspace] = (byWorkspace[workspace] ?? 0) + 1;
      const token = tokenize(finding.name).find((t) => CONFIG.tokens.includes(t)) ?? '?';
      byToken[token] = (byToken[token] ?? 0) + 1;
    }
  }
  return {
    byToken,
    byWorkspace,
    exemptByReason,
    frozen: freezable(all).length,
    noted: all.filter((f) => !f.exempt && f.note?.ok).length,
  };
}

/** Rewrites the whole baseline from the tracked tree. The ONLY way entries are added. */
export function bootstrapBaseline(root = REPO_ROOT, { quiet = false } = {}) {
  const scanned = scanWorkingTree(root, trackedCandidates(root));
  const byWorkspace = buildBaseline(scanned);
  writeBaselines(root, byWorkspace);
  const report = summarise(scanned);
  if (!quiet) {
    console.log(
      `tunables bootstrap wrote ${report.frozen} entries (${report.noted} noted need none).`,
    );
    console.log(JSON.stringify(report, null, 2));
  }
  return report;
}

// -------------------------------------------------------------- check-baseline

/**
 * Added baseline keys whose constant already stood in the same file at `base`, with the same value.
 * A stricter detector lists such old numbers for the first time; they are not new constants.
 */
function judgedLateKeys(root, base, previous, current) {
  const added = new Map();
  for (const [workspace, entries] of current) {
    const before = previous.get(workspace) ?? {};
    for (const [key, value] of Object.entries(entries)) {
      if (before[key] !== undefined) continue;
      const path = key.slice(0, key.indexOf('::'));
      added.set(path, [...(added.get(path) ?? []), [key, value]]);
    }
  }
  const paths = [...added.keys()];
  const blobs = readObjects(
    root,
    paths.map((path) => `${base}:${path}`),
  );
  const late = new Set();
  for (const path of paths) {
    const text = blobs.get(`${base}:${path}`);
    if (text === null) continue;
    const old = new Map(freezable(analyzeText(path, text)).map((f) => [f.key, f.value]));
    for (const [key, value] of added.get(path)) if (old.get(key) === value) late.add(key);
  }
  return late;
}

/** Baseline lines that grew against another version: added keys (not in `late`), or a changed value. */
export function baselineGrowth(previous, current, late = new Set()) {
  const growth = [];
  for (const [workspace, entries] of current) {
    const before = previous.get(workspace) ?? {};
    for (const [key, value] of Object.entries(entries)) {
      if (before[key] === undefined) {
        if (!late.has(key)) growth.push(`${key} was added (${value})`);
      } else if (before[key] !== value) growth.push(`${key} changed ${before[key]} -> ${value}`);
    }
  }
  return growth.sort(cmp);
}

/** Compares the working-tree baseline with the one at `base`. status: none | badref | ok | grew. */
export function compareBaselineToRef(root, base) {
  let listing;
  try {
    listing = nulList(
      git(root, ['ls-tree', '-r', '-z', '--name-only', base, '--', BASELINE_DIR_REL]),
    );
  } catch {
    return { status: 'badref', growth: [] };
  }
  const files = listing.filter((p) => p.endsWith('.json'));
  if (files.length === 0) return { status: 'none', growth: [] };
  const blobs = readObjects(
    root,
    files.map((p) => `${base}:${p}`),
  );
  const previous = new Map(
    files.map((p) => [
      p.split('/').pop().slice(0, -5),
      JSON.parse(blobs.get(`${base}:${p}`)).entries ?? {},
    ]),
  );
  const current = readBaselines(root);
  const growth = baselineGrowth(previous, current, judgedLateKeys(root, base, previous, current));
  return { status: growth.length > 0 ? 'grew' : 'ok', growth };
}

function checkBaseline(root, base) {
  const { status, growth } = compareBaselineToRef(root, base);
  if (status === 'badref') {
    console.error(
      `tunables baseline: ${base} does not resolve to a commit; fetch it or pass --base=<ref>.`,
    );
    process.exitCode = 1;
  } else if (status === 'none') {
    console.log(
      `tunables baseline: none at ${base}; nothing to compare (the change introducing it).`,
    );
  } else if (status === 'grew') {
    console.error(
      `tunables baseline FAILED - it grew against ${base}; only autosync may remove entries:`,
    );
    for (const line of growth.slice(0, 60)) console.error(`  ${line}`);
    process.exitCode = 1;
  } else {
    console.log(`tunables baseline OK - no entry was added or changed against ${base}.`);
  }
}

// --------------------------------------------------------------------- explain

function explain(root, path) {
  const rel = path.split('\\').join('/').replace(/^\.\//u, '');
  if (!isCandidatePath(rel)) {
    console.log(
      `${rel}: not a candidate (production .ts under apps|packages/*/src, not a test/generated/settings file).`,
    );
    return;
  }
  const text = readFileSync(join(root, rel), 'utf8');
  const findings = analyzeText(rel, text);
  const lookup = baselineLookup(readBaselines(root));
  if (findings.length === 0) console.log(`${rel}: no tunable-named numeric constant.`);
  const entries = lookup(rel);
  for (const finding of findings) {
    let state;
    if (classify(finding, entries) === 'exempt') state = `exempt (${finding.exempt})`;
    else if (finding.note?.ok) state = `ok: invariant(${finding.note.category})`;
    else if (entries[finding.key] === finding.value) state = 'frozen in the baseline';
    else if (finding.note) state = `FAIL: invariant note rejected - ${finding.note.reason}`;
    else if (entries[finding.key] !== undefined) {
      state = `FAIL: baselined at ${entries[finding.key]}, value changed`;
    } else state = 'FAIL: new tunable constant';
    console.log(`${rel}:${finding.line}  ${finding.name} = ${finding.value}  [${state}]`);
  }
}

// ------------------------------------------------------------------------ main

const flag = (name) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

function main() {
  const [command = 'check', target] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  if (command === 'check') {
    const { ok } = process.argv.includes('--staged') ? checkStaged() : checkFull();
    if (!ok) process.exitCode = 1;
  } else if (command === 'bootstrap') bootstrapBaseline(REPO_ROOT);
  else if (command === 'check-baseline') checkBaseline(REPO_ROOT, flag('base') ?? 'origin/main');
  else if (command === 'explain' && target) explain(REPO_ROOT, target);
  else {
    console.error(
      'usage: ratchet.mjs <check [--staged] | bootstrap | check-baseline --base=<ref> | explain <path>>',
    );
    process.exitCode = 2;
  }
}

if (isMain(import.meta.url)) main();
