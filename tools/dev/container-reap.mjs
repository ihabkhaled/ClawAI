#!/usr/bin/env node
/**
 * Cleanup inside a long-lived agent container such as `claw-linux-push` (rules/81).
 *
 *   node tools/dev/container-reap.mjs            report only
 *   node tools/dev/container-reap.mjs --apply    delete
 *
 * Agents leave repository copies behind (`/work-*`, `/cqsrc*`, `/tmp/*`). From an
 * idle copy that no process uses, only `node_modules` and `.next` go. A copy itself
 * is never deleted: submodule commits, nested repositories, ignored files and
 * staged-only content cannot be proven saved elsewhere. CodeQL databases go too.
 * Outside such a container the script does nothing.
 */
import { existsSync, readFileSync, readlinkSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { entries, IDLE_HOURS, isRealDir, sizeOf, touchedSince } from './disk-cleanup.mjs';

const HOUR_MS = 3_600_000;
const GB = 1e9;
const REBUILDABLE = new Set(['node_modules', '.next']);
// invariant(safety): the push checkout and the mounts are never touched: the push needs its installed packages.
const PROTECTED = new Set(['work', 'src', 'scripts']);
const COPY_NAME = /^(work|cqsrc|wra)/;

const realDirs = (dir) =>
  entries(dir)
    .filter(isRealDir)
    .map((e) => path.join(dir, e.name));

/** Copies made by agents: named checkouts at the root, and anything under the temp folder. */
export function copyFolders(root) {
  const named = realDirs(root).filter((dir) => COPY_NAME.test(path.basename(dir)));
  return [...named, ...realDirs(path.join(root, 'tmp'))];
}

/** Working directories and command lines of every running process. */
export function busyText(procDir = '/proc') {
  return entries(procDir)
    .filter((e) => /^\d+$/.test(e.name) && Number(e.name) !== process.pid)
    .map((e) => {
      const base = path.join(procDir, e.name);
      try {
        return `${readlinkSync(path.join(base, 'cwd'))}\n${readFileSync(path.join(base, 'cmdline'), 'utf8')}`;
      } catch {
        return '';
      }
    })
    .join('\n');
}

const mentions = (text, dir) =>
  text.split(/[\n\0 ='"]+/).some((word) => word === dir || word.startsWith(`${dir}${path.sep}`));

function isIdle(dir, since) {
  const log = path.join(dir, '.git', 'logs', 'HEAD');
  if (existsSync(log) && statSync(log).mtimeMs > since) return false;
  return statSync(dir).mtimeMs <= since && !touchedSince(dir, since);
}

function rebuildableFolders(dir) {
  return realDirs(dir).flatMap((child) => {
    const name = path.basename(child);
    if (name === '.git') return [];
    return REBUILDABLE.has(name) ? [child] : rebuildableFolders(child);
  });
}

function codeqlDatabases(dir, depth = 3) {
  if (existsSync(path.join(dir, 'codeql-database.yml'))) return [dir];
  return depth === 0 ? [] : realDirs(dir).flatMap((child) => codeqlDatabases(child, depth - 1));
}

/** What can be removed under `root`. Nothing is deleted here. */
export function reapTargets({ root, since, busy }) {
  const copies = copyFolders(root);
  const free = (dir) =>
    !PROTECTED.has(path.basename(dir)) && !mentions(busy, dir) && isIdle(dir, since);
  const targets = copies.filter(free).flatMap(rebuildableFolders);
  return [...targets, ...codeqlDatabases(path.join(root, 'opt', 'cq')).filter(free)];
}

function main() {
  // `/src` mounted with a repository marks the agent containers this is meant for.
  if (!existsSync('/.dockerenv') || !existsSync('/src/.git')) return;
  const apply = process.argv.includes('--apply');
  const since = Date.now() - IDLE_HOURS * HOUR_MS;
  let total = 0;
  for (const target of reapTargets({ root: '/', since, busy: busyText() })) {
    try {
      const size = sizeOf(target);
      if (apply) rmSync(target, { recursive: true, force: true });
      total += size;
      console.log(`  ${(size / GB).toFixed(2)} GB ${target}`);
    } catch (error) {
      console.log(`  kept ${target}: ${error.code ?? error.message}`);
    }
  }
  console.log(`${apply ? 'freed' : 'can free'} ${(total / GB).toFixed(2)} GB in this container`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
