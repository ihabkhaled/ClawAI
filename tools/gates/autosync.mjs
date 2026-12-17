#!/usr/bin/env node
// Pre-commit auto-sync (ADR-202): every gate whose fix is deterministic and
// derived is satisfied HERE, from the staged set, and the result is staged so
// the commit carries it. One line is printed per auto-fix. Nothing here
// judges anything: it only removes ratchet debt that is provably gone, raises
// recorded floors to the declared values, and re-derives generated numbers.
//
//   1. format baseline    drop entries whose file was deleted or whose staged
//                         bytes no longer match the recorded hash (the entry can
//                         never grant a legacy pass again; check still judges the file)
//   2. lint baseline      drop entries for staged source files (lint-staged just
//                         proved them at 0 warnings with --max-warnings 0) and
//                         for deleted files
//   3. tunables baseline  drop entries whose file left the index or whose staged
//                         bytes no longer declare the constant (never adds one)
//   4. coverage table     `thresholds.mjs sync` when a vitest config is staged
//                         (records declared thresholds, never lowers one)
//   5. dependency audit   tools/security/audit-fix.mjs --hook (throttled)
//
// A baseline file with UNSTAGED edits is never touched (that would sweep
// someone's in-flight work into the commit).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

import { createHash } from 'node:crypto';

import { git, gitPaths, readBlobs } from '../lib/git.mjs';
import { normalizeEol, stableStringify } from '../lib/fact.mjs';
import { isMain, readJson, repoPath } from '../lib/repo.mjs';
import { analyzeText, deadTunableEntries } from '../tunables/lib.mjs';

/** Same digest tools/format/ratchet.mjs records (kept local: that module loads prettier). */
export const formattingContentHash = (source) =>
  createHash('sha256').update(normalizeEol(source)).digest('hex');

const FORMAT_BASELINE = 'tools/format/baseline.json';
const LINT_BASELINE = 'tools/lint/warnings-baseline.json';
const TUNABLES_BASELINE_DIR = 'tools/tunables/baseline';
const COVERAGE_TABLE = 'tools/coverage/thresholds.json';
const LINTED = /\.(?:ts|tsx|js|jsx)$/u;

/** Format-baseline entries that can no longer apply. */
export function deadFormatEntries(violations, { inIndex, stagedBlob }) {
  const dead = [];
  for (const [path, recorded] of Object.entries(violations)) {
    if (!inIndex(path)) {
      dead.push(path);
      continue;
    }
    const blob = stagedBlob(path);
    if (blob !== null && formattingContentHash(blob) !== recorded) dead.push(path);
  }
  return dead.sort();
}

/** Lint-baseline files to drop: deleted, or staged and therefore proven clean by lint-staged. */
export function deadLintEntries(warnings, { staged, inIndex, lintStagedCovers }) {
  const stagedSet = new Set(staged);
  return Object.keys(warnings)
    .filter((file) => !inIndex(file) || (stagedSet.has(file) && lintStagedCovers(file)))
    .sort();
}

/** Mirrors .lintstagedrc.cjs: which files its Oxlint step lints. */
export function lintStagedCovers(file) {
  return (
    LINTED.test(file) &&
    !file.includes('agent-cli/') &&
    !file.startsWith('.ai/') &&
    !file.endsWith('/AGENTS.md')
  );
}

const hasUnstaged = (rel) => {
  try {
    git(['diff', '--quiet', '--', rel]);
    return false;
  } catch {
    return true;
  }
};

function indexPaths() {
  return new Set(gitPaths(['ls-files']));
}

function stagedFiles() {
  return gitPaths(['diff', '--cached', '--name-only', '--diff-filter=ACMR']);
}

/** The staged text of one file, or null when the index has none. */
function stagedBlob(path) {
  return readBlobs([`:${path}`]).get(`:${path}`) ?? null;
}

function writeAndStage(rel, text, line) {
  if (normalizeEol(readFileSync(repoPath(rel), 'utf8')) === normalizeEol(text)) return false;
  writeFileSync(repoPath(rel), text);
  git(['add', '--', rel]);
  console.log(`autosync: ${line}`);
  return true;
}

function syncFormatBaseline(index) {
  if (!existsSync(repoPath(FORMAT_BASELINE)) || hasUnstaged(FORMAT_BASELINE)) return;
  const document = readJson(repoPath(FORMAT_BASELINE));
  if (!document?.violations) return;
  // One `git cat-file --batch` for every entry still in the index: the baseline lists hundreds of
  // files and a `git show` process per entry was the slowest step of a commit.
  const blobs = readBlobs(
    Object.keys(document.violations)
      .filter((p) => index.has(p))
      .map((p) => `:${p}`),
  );
  const dead = deadFormatEntries(document.violations, {
    inIndex: (p) => index.has(p),
    stagedBlob: (p) => blobs.get(`:${p}`) ?? null,
  });
  if (dead.length === 0) return;
  const next = {
    ...document,
    violations: Object.fromEntries(
      Object.entries(document.violations).filter(([p]) => !dead.includes(p)),
    ),
  };
  writeAndStage(
    FORMAT_BASELINE,
    stableStringify(next),
    `format baseline shrank by ${dead.length} entr${dead.length === 1 ? 'y' : 'ies'} (staged)`,
  );
}

function syncLintBaseline(index, staged) {
  if (!existsSync(repoPath(LINT_BASELINE)) || hasUnstaged(LINT_BASELINE)) return;
  const document = readJson(repoPath(LINT_BASELINE));
  if (!document?.warnings) return;
  const dead = deadLintEntries(document.warnings, {
    staged,
    inIndex: (p) => index.has(p),
    lintStagedCovers,
  });
  if (dead.length === 0) return;
  const warnings = Object.fromEntries(
    Object.entries(document.warnings).filter(([f]) => !dead.includes(f)),
  );
  writeAndStage(
    LINT_BASELINE,
    stableStringify({ warnings }),
    `lint warning baseline shrank by ${dead.length} file(s) (staged)`,
  );
}

function syncTunablesBaseline(index, staged) {
  const dir = repoPath(TUNABLES_BASELINE_DIR);
  if (!existsSync(dir)) return;
  const stagedSet = new Set(staged);
  const liveKeys = (path) => {
    if (!stagedSet.has(path)) return null;
    const blob = stagedBlob(path);
    return new Set(
      (blob === null ? [] : analyzeText(path, blob)).filter((f) => !f.exempt).map((f) => f.key),
    );
  };
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    const rel = `${TUNABLES_BASELINE_DIR}/${file}`;
    const document = readJson(repoPath(rel));
    if (!document?.entries) continue;
    const dead = deadTunableEntries(document.entries, { inIndex: (p) => index.has(p), liveKeys });
    if (dead.length === 0 || hasUnstaged(rel)) continue;
    const entries = Object.fromEntries(
      Object.entries(document.entries).filter(([key]) => !dead.includes(key)),
    );
    writeAndStage(
      rel,
      stableStringify({ ...document, entries }),
      `tunables baseline ${file.slice(0, -5)} shrank by ${dead.length} entr${dead.length === 1 ? 'y' : 'ies'} (staged)`,
    );
  }
}

function syncCoverageTable(staged) {
  if (
    !staged.some((f) => /(^|\/)vitest\.config\.[cm]?[jt]s$/u.test(f)) ||
    hasUnstaged(COVERAGE_TABLE)
  )
    return;
  execFileSync(process.execPath, ['tools/coverage/thresholds.mjs', 'sync'], { stdio: 'ignore' });
  try {
    git(['diff', '--quiet', '--', COVERAGE_TABLE]);
  } catch {
    git(['add', '--', COVERAGE_TABLE]);
    console.log('autosync: coverage threshold table recorded the declared thresholds (staged)');
  }
}

function syncAudit() {
  try {
    execFileSync(process.execPath, ['tools/security/audit-fix.mjs', '--hook'], {
      stdio: 'inherit',
    });
    return true;
  } catch {
    return false;
  }
}

export function autosync() {
  const staged = stagedFiles();
  const index = indexPaths();
  syncFormatBaseline(index);
  syncLintBaseline(index, staged);
  syncTunablesBaseline(index, staged);
  syncCoverageTable(staged);
  return syncAudit();
}

if (isMain(import.meta.url)) {
  try {
    process.exit(autosync() ? 0 : 1);
  } catch (error) {
    console.error(`✖ autosync: ${error.message}`);
    process.exit(1);
  }
}
