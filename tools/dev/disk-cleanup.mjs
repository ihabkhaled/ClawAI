#!/usr/bin/env node
/**
 * Developer-machine disk report and safe cleanup (rules/81).
 *
 *   npm run disk:check            report only, deletes nothing
 *   npm run disk:clean            delete the regenerable things listed below
 *
 * Deletes only: `node_modules` inside idle agent temp copies, VSIX copies that are
 * byte-identical to one in the repository, WSL swap files left from before the last
 * boot, old downloaded VS Code test builds, Docker build cache, and what
 * container-reap.mjs finds inside the agent containers. It never removes a Docker
 * image, container or volume; those are printed for the owner to decide.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  statfsSync,
} from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOUR_MS = 3_600_000;
// invariant(safety): a copy touched this recently may belong to a running agent.
export const IDLE_HOURS = 3;
// invariant(safety): newest downloaded editor builds kept, plus the oldest (the supported floor).
const KEEP_NEWEST_EDITORS = 1;
const GB = 1e9;
// invariant(wiring): long-lived agent containers that collect repository copies.
const AGENT_CONTAINERS = ['claw-linux-push'];
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const entries = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** Real directories only: a link or junction is never followed. */
export const isRealDir = (entry) => entry.isDirectory() && !entry.isSymbolicLink();

export function sizeOf(target) {
  const stats = lstatSync(target);
  if (!stats.isDirectory()) return stats.size;
  return entries(target).reduce((sum, e) => sum + sizeOf(path.join(target, e.name)), 0);
}

/** True when a file under `dir` changed after `since` (dependencies and git data ignored). */
export function touchedSince(dir, since) {
  return entries(dir).some((entry) => {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.isSymbolicLink()) {
      return false;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return touchedSince(full, since);
    return statSync(full).mtimeMs > since;
  });
}

/** `node_modules` folders whose owning copy is idle. */
export function idleDependencyFolders(root, since) {
  return entries(root)
    .filter(isRealDir)
    .flatMap((entry) => {
      const full = path.join(root, entry.name);
      if (entry.name === '.git') return [];
      if (entry.name !== 'node_modules') return idleDependencyFolders(full, since);
      return touchedSince(root, since) || lstatSync(full).mtimeMs > since ? [] : [full];
    });
}

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Idle `builds/*.vsix` copies that are byte-identical to the repository's own file. */
export function duplicateBuilds(root, originals, since) {
  return entries(root)
    .filter(isRealDir)
    .flatMap((entry) => {
      const full = path.join(root, entry.name);
      if (entry.name === 'node_modules' || entry.name === '.git') return [];
      if (entry.name !== 'builds') return duplicateBuilds(full, originals, since);
      // A copy somebody is still working in keeps every file it has.
      if (touchedSince(root, since)) return [];
      return entries(full)
        .filter((file) => file.isFile() && file.name.endsWith('.vsix'))
        .map((file) => path.join(full, file.name))
        .filter((file) => {
          const original = path.join(originals, path.basename(file));
          return (
            existsSync(original) &&
            statSync(file).mtimeMs < since &&
            digest(file) === digest(original)
          );
        });
    });
}

/** Downloaded editor builds to drop: all but the oldest and the newest. */
export function oldEditorBuilds(cacheDir) {
  const version = (name) => name.split('-').pop();
  const found = entries(cacheDir)
    .filter((e) => isRealDir(e) && e.name.startsWith('vscode-') && e.name.includes('-archive-'))
    .map((e) => e.name)
    .sort((a, b) => version(a).localeCompare(version(b), 'en', { numeric: true }));
  return found.slice(1, -KEEP_NEWEST_EDITORS).map((name) => path.join(cacheDir, name));
}

/** WSL writes a swap disk per boot into %TEMP% and can leave it behind. */
export function staleSwapFiles(tempDir, bootMs) {
  return entries(tempDir)
    .filter(isRealDir)
    .map((e) => path.join(tempDir, e.name, 'swap.vhdx'))
    .filter((file) => existsSync(file) && statSync(file).mtimeMs < bootMs);
}

const docker = (args) => {
  try {
    return execFileSync('docker', args, { encoding: 'utf8', timeout: 600_000 }).trim();
  } catch {
    return 'docker not available';
  }
};

function freeSpace() {
  return ['C:\\', 'D:\\', '/']
    .filter((drive) => (process.platform === 'win32') === drive.includes(':') && existsSync(drive))
    .map((drive) => {
      const stats = statfsSync(drive);
      return `${drive} ${((stats.bavail * stats.bsize) / GB).toFixed(1)} GB free`;
    });
}

function main() {
  const apply = process.argv.includes('--apply');
  const since = Date.now() - IDLE_HOURS * HOUR_MS;
  const temp = tmpdir();
  const agentTemp = path.join(temp, 'claude');
  const extension = path.join(REPO_ROOT, 'apps', 'claw-coding-agent');
  const groups = {
    'dependencies in idle temp copies': idleDependencyFolders(agentTemp, since),
    'duplicate VSIX copies': duplicateBuilds(agentTemp, path.join(extension, 'builds'), since),
    'stale WSL swap files': staleSwapFiles(temp, Date.now() - uptime() * 1000),
    'old VS Code test builds': oldEditorBuilds(path.join(extension, '.vscode-test')),
  };
  console.log(freeSpace().join(' | '));
  for (const [label, targets] of Object.entries(groups)) {
    let total = 0;
    for (const target of targets) {
      try {
        const size = sizeOf(target);
        // rmSync removes a link or junction itself and never walks into its target.
        if (apply) rmSync(target, { recursive: true, force: true });
        total += size;
      } catch (error) {
        console.log(`  kept ${target}: ${error.code ?? error.message}`);
      }
    }
    console.log(`${apply ? 'freed' : 'can free'} ${(total / GB).toFixed(2)} GB: ${label}`);
  }
  if (apply) console.log(docker(['builder', 'prune', '-f', '--filter', 'until=48h']));
  for (const name of AGENT_CONTAINERS) {
    const reap = ['exec', name, 'node', '/src/tools/dev/container-reap.mjs'];
    console.log(`${name}:\n${docker(apply ? [...reap, '--apply'] : reap)}`);
  }
  console.log('\nOwner decides (nothing below is touched):');
  console.log(docker(['system', 'df']));
  console.log(docker(['ps', '-a', '--size', '--format', '{{.Size}}\t{{.Names}}']));
  console.log(docker(['volume', 'ls', '--filter', 'dangling=true']));
  console.log(
    '\nDocker disk file never shrinks by itself: run scripts/ops/docker-compact.ps1 when no agent is working.',
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
