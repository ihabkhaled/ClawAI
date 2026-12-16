#!/usr/bin/env node
// CodeQL runs as a few parallel jobs, one per partition of the source tree, and
// every partition has its own config in .github/codeql/<name>.yml. The security
// gate must keep scanning exactly what one whole-repository scan scanned, so this
// module proves it from the files themselves:
//
//   node tools/affected/codeql-partitions.mjs check
//
// 1. every tracked file the old scan covered (everything outside the four noise
//    ignores) is included by at least one partition: a new folder cannot fall out;
// 2. a file outside the shared packages belongs to exactly one partition, and every
//    shared-package file belongs to all of them, so a partition sees the packages
//    its services import and nothing is scanned twice by accident;
// 3. every partition keeps the noise ignores of the old config.
//
// The check reads the configs with a reader for the small YAML subset they use
// (two lists of plain paths), because it runs in a job with no install. The unit
// test compares that reader with js-yaml.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { gitLines } from '../lib/git.mjs';
import { isMain, repoPath } from '../lib/repo.mjs';

export const CONFIG_DIR = '.github/codeql';

/** Folders every partition includes, because services import them (packages/shared-*). */
export const SHARED_DIRS = ['packages'];

/** The ignores of the whole-repository scan this replaces. Each partition keeps all of them. */
export const NOISE_IGNORES = [
  '**/node_modules/**',
  '**/dist/**',
  '**/src/generated/**',
  '**/.next/**',
];

/** Config files, sorted: one partition per file, named after the file. */
export function partitionFiles(dir = repoPath(CONFIG_DIR)) {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.yml'))
    .sort();
}

/**
 * `{ paths, pathsIgnore }` from a partition config. Understands exactly what the
 * configs use: `name:`, `paths:` and `paths-ignore:` with `- item` lines, comments
 * and blank lines. Anything else is an error, never a silent guess.
 */
export function parsePartitionConfig(text) {
  const result = { name: undefined, paths: [], pathsIgnore: [] };
  let list = null;
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.replace(/\s+#.*$/u, '');
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const key = /^(name|paths|paths-ignore):\s*(.*)$/u.exec(line);
    if (key) {
      if (key[1] === 'name') {
        result.name = key[2].replace(/^['"]|['"]$/gu, '');
        list = null;
      } else {
        if (key[2] !== '') throw new Error(`${key[1]} must be a list, found: ${line}`);
        list = key[1] === 'paths' ? result.paths : result.pathsIgnore;
      }
      continue;
    }
    const item = /^ {2}- (?:'([^']*)'|"([^"]*)"|([^\s'"#][^\s#]*))\s*$/u.exec(line);
    if (item && list) {
      list.push(item[1] ?? item[2] ?? item[3]);
      continue;
    }
    throw new Error(`Unsupported line in a CodeQL partition config: ${line}`);
  }
  return result;
}

/**
 * Whether one config pattern matches a repository-relative path. Only the two
 * shapes the configs use are understood: a plain path (the file or everything
 * below the folder) and a folder name anywhere, written `**` + `/name/` + `**`.
 */
export function patternMatches(pattern, file) {
  const anywhere = /^\*\*\/([^*]+)\/\*\*$/u.exec(pattern);
  if (anywhere) {
    // The folder path (one or more names) anywhere among the file's folders.
    const wanted = anywhere[1].split('/');
    const folders = file.split('/').slice(0, -1);
    return folders.some((_, start) => wanted.every((name, i) => folders[start + i] === name));
  }
  if (pattern.includes('*') || pattern.startsWith('/') || pattern.startsWith('./')) {
    throw new Error(`Unsupported CodeQL path pattern: ${pattern}`);
  }
  const plain = pattern.replace(/\/$/u, '');
  return file === plain || file.startsWith(`${plain}/`);
}

/** Whether the partition scans the file: inside `paths` (or anywhere when empty) and not ignored. */
export function partitionIncludes(partition, file) {
  const inside =
    partition.paths.length === 0 ||
    partition.paths.some((pattern) => patternMatches(pattern, file));
  return inside && !partition.pathsIgnore.some((pattern) => patternMatches(pattern, file));
}

/** True for a file the old whole-repository scan skipped. */
export function isNoise(file) {
  return NOISE_IGNORES.some((pattern) => patternMatches(pattern, file));
}

/**
 * Check a set of tracked files against the partitions.
 * Returns the problems (empty when the union is exact) and each partition's size.
 */
export function checkPartitions(partitions, files) {
  const problems = [];
  const sizes = Object.fromEntries(partitions.map(({ name }) => [name, 0]));
  for (const partition of partitions) {
    for (const ignore of NOISE_IGNORES) {
      if (!partition.pathsIgnore.includes(ignore)) {
        problems.push(`${partition.name}: lost the old ignore ${ignore}`);
      }
    }
    for (const dir of SHARED_DIRS) {
      if (!partitionIncludes(partition, `${dir}/x/src/probe.ts`)) {
        problems.push(`${partition.name}: does not include the shared folder ${dir}`);
      }
    }
  }
  for (const file of files) {
    if (isNoise(file)) continue;
    const owners = partitions.filter((partition) => partitionIncludes(partition, file));
    for (const owner of owners) sizes[owner.name] += 1;
    if (owners.length === 0) {
      problems.push(`${file}: in no partition (the old scan covered it)`);
      continue;
    }
    const shared = SHARED_DIRS.some((dir) => file.startsWith(`${dir}/`));
    if (shared && owners.length !== partitions.length) {
      problems.push(
        `${file}: a shared file that only ${owners.map((o) => o.name).join(', ')} scan`,
      );
    }
    if (!shared && owners.length > 1) {
      problems.push(`${file}: scanned by ${owners.map((o) => o.name).join(' and ')}`);
    }
  }
  return { problems, sizes };
}

function walk(root, relative = '') {
  const files = [];
  for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      // Never descend into what the old scan ignored: node_modules alone is gigabytes.
      if (entry.name !== '.git' && !isNoise(`${path}/probe`)) files.push(...walk(root, path));
    } else files.push(path);
  }
  return files;
}

/**
 * The repository's files: `git ls-files` when there is a repository, else a walk
 * (a clean `git archive` export has files and no .git; the CI parity gate runs there).
 */
export function trackedFiles(root = repoPath()) {
  try {
    return gitLines(['-C', root, 'ls-files']);
  } catch {
    return walk(root);
  }
}

/** The partitions from .github/codeql, named after their files. */
export function loadPartitions(dir = repoPath(CONFIG_DIR)) {
  return partitionFiles(dir).map((file) => ({
    ...parsePartitionConfig(readFileSync(join(dir, file), 'utf8')),
    name: file.replace(/\.yml$/u, ''),
  }));
}

function main() {
  const partitions = loadPartitions();
  if (partitions.length < 2) throw new Error('Expected at least two CodeQL partitions.');
  const { problems, sizes } = checkPartitions(partitions, trackedFiles());
  for (const [name, count] of Object.entries(sizes))
    console.log(`CodeQL partition ${name}: ${String(count)} files`);
  for (const problem of problems.slice(0, 40)) console.error(`::error::${problem}`);
  if (problems.length > 0) {
    console.error(`${String(problems.length)} CodeQL partition problem(s).`);
    return false;
  }
  console.log(
    'CodeQL partitions: the union equals the old whole-repository scan, shared packages in every one.',
  );
  return true;
}

if (isMain(import.meta.url)) {
  try {
    process.exit(main() ? 0 : 1);
  } catch (error) {
    console.error(`✖ ${error.message}`);
    process.exit(1);
  }
}
