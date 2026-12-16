#!/usr/bin/env node
// Lint a list of files with Oxlint, the way the commit hook and the root checks need it.
//
//   node tools/lint/lint-files.mjs [--fix] [--max-warnings <n>] <file>...    (paths from the repo root)
//
// Oxlint's type-aware setting may only live in a root config, and every workspace is its own root
// (its own oxlint config, its own tsconfig). So the files are grouped by workspace and each group is
// one Oxlint run with that workspace as the working directory, exactly like `npm run lint` there.
//
// Exit code: 1 when any group has an error, or more warnings than --max-warnings. A file an ignore
// pattern covers is skipped without a warning (ESLint's --no-warn-ignored). A workspace with no
// Oxlint config fails loudly: a hook that cannot find its linter must not pass.
import { spawnSync } from 'node:child_process';
import { relative, sep } from 'node:path';

import { isMain, repoPath } from '../lib/repo.mjs';

import { findOxlintConfig, OXLINT_BIN, typeFlag, usesTypeAware } from './oxlint/run.mjs';

const WORKSPACE_DIR = /^((?:apps|packages)\/[^/]+)\//u;

/** `{ dir, files }[]`: the files of each workspace, relative to that workspace; root files have dir `.`. */
export function groupByWorkspace(files) {
  const groups = new Map();
  for (const file of files) {
    const posix = file.split(sep).join('/');
    const dir = WORKSPACE_DIR.exec(posix)?.[1] ?? '.';
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(dir === '.' ? posix : posix.slice(dir.length + 1));
  }
  return [...groups].map(([dir, list]) => ({ dir, files: list }));
}

/** The Oxlint argument list for one group. */
export function oxlintArgs({ fix, maxWarnings, config, files, typeAware = false }) {
  return [
    OXLINT_BIN,
    '-c',
    config,
    ...typeFlag(typeAware),
    ...(fix ? ['--fix'] : []),
    ...(maxWarnings === undefined ? [] : [`--max-warnings=${maxWarnings}`]),
    '--no-error-on-unmatched-pattern',
    ...files,
  ];
}

function parseArgs(argv) {
  const options = { fix: false, maxWarnings: undefined, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--fix') options.fix = true;
    else if (argv[i] === '--max-warnings') options.maxWarnings = Number(argv[(i += 1)]);
    else if (argv[i].startsWith('--max-warnings=')) options.maxWarnings = Number(argv[i].slice(15));
    else options.files.push(argv[i]);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  let failed = false;
  for (const group of groupByWorkspace(
    options.files.map((f) => relative(repoPath(), repoPath(f))),
  )) {
    const cwd = repoPath(group.dir);
    const config = findOxlintConfig(cwd);
    if (!config) {
      console.error(
        `✖ no Oxlint config for ${group.dir}: add oxlint.config.ts there (or at the repo root)`,
      );
      failed = true;
      continue;
    }
    const result = spawnSync(
      process.execPath,
      oxlintArgs({ ...options, config, files: group.files, typeAware: usesTypeAware(cwd) }),
      {
        cwd,
        stdio: 'inherit',
      },
    );
    failed ||= result.status !== 0;
  }
  process.exit(failed ? 1 : 0);
}

if (isMain(import.meta.url)) main();
