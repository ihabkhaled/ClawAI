// Root-invariant checks for the local hooks. A change outside every workspace —
// the lockfile, the lint config, a root tsconfig, the hooks themselves — used
// to print "local scope" and run nothing at all. Each class below now runs the
// cheapest check that can actually fail for it; CI still runs the full
// all-workspace pass on any root-invariant change.
import { readJson, repoPath } from '../lib/repo.mjs';
import { npmInvocation } from '../lib/npm.mjs';

const LOCKFILE =
  /^(?:package-lock\.json|(?:apps|packages)\/[^/]+\/package\.json|package\.json|\.npmrc)$/u;
// The Oxlint configs (root and per workspace), the shared Oxlint code and the architecture rules.
const LINT_CONFIG =
  /^(?:\.lintstagedrc\.cjs$|(?:(?:apps|packages)\/[^/]+\/)?(?:oxlint\.config\.(?:mts|ts|mjs|js)|\.oxlintrc\.jsonc?|oxlint-[^/]+\.mjs)$|tools\/lint\/(?:oxlint\/|architecture\/|lint-files\.mjs$))/u;
const ROOT_TSCONFIG = /^tsconfig[^/]*\.json$/u;
const TOOLING = /^(?:tools\/|scripts\/|\.husky\/)/u;
const WORKFLOW = /^\.github\/workflows\//u;

/** Paths under these trees are lintable by the workspaces' Oxlint configs. */
const LINTABLE = /^(?:apps|packages)\/[^/]+\/src\/.*\.(?:ts|tsx)$/u;

/**
 * Files per lint invocation. One command line naming every changed file overflowed
 * Windows' limit (spawn ENAMETOOLONG at 488 files, 2026-11-22), so targets are batched.
 */
export const LINT_BATCH_SIZE = 80;

/** A small, always-present file used to prove the lint config still loads. */
export const LINT_CANARY = 'packages/shared-constants/src/index.ts';

function tsconfigExtends(workspaceDir, rootConfig) {
  const config = readJson(repoPath(workspaceDir, 'tsconfig.json'));
  const parents = [config?.extends].flat().filter(Boolean);
  return parents.some((parent) => parent.replace(/^(?:\.\.\/)+/u, '') === rootConfig);
}

/**
 * The root checks a set of changed files calls for, as runnable tasks.
 * `includeTooling` adds the tooling test suite (pre-push only; it is the
 * slowest root check and pre-commit must stay fast).
 */
export function planRootChecks(files, workspaces, { includeTooling = false } = {}) {
  const tasks = [];
  const reasons = [];
  const npmTask = (name, args) => {
    const [command, commandArgs, options] = npmInvocation(args);
    tasks.push({ name, command, args: commandArgs, options });
  };

  if (files.some((f) => LOCKFILE.test(f))) {
    reasons.push('lockfile/package.json changed → lockfile consistency (npm ci --dry-run)');
    npmTask('lockfile-consistency', [
      'ci',
      '--dry-run',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ]);
  }

  if (files.some((f) => LINT_CONFIG.test(f))) {
    const lintable = files.filter((f) => LINTABLE.test(f));
    const targets = lintable.length > 0 ? lintable : [LINT_CANARY];
    reasons.push(`Lint config changed → architecture:check + lint ${targets.length} file(s)`);
    npmTask('architecture-check', ['run', 'architecture:check']);
    for (let start = 0; start < targets.length; start += LINT_BATCH_SIZE) {
      const batch = start / LINT_BATCH_SIZE;
      tasks.push({
        name: batch === 0 ? 'lint-config-loads' : `lint-config-loads ${batch + 1}`,
        command: process.execPath,
        args: [
          'tools/lint/lint-files.mjs',
          '--max-warnings',
          '0',
          ...targets.slice(start, start + LINT_BATCH_SIZE),
        ],
        options: {},
      });
    }
  }

  for (const config of files.filter((f) => ROOT_TSCONFIG.test(f))) {
    const extenders = workspaces.filter((ws) => tsconfigExtends(ws.dir, config));
    reasons.push(`${config} changed → typecheck ${extenders.length} extending workspace(s)`);
    for (const ws of extenders)
      npmTask(`typecheck ${ws.name}`, ['run', 'typecheck', '--workspace', ws.name]);
  }

  if (includeTooling && files.some((f) => TOOLING.test(f))) {
    reasons.push('tools/scripts/hooks changed → tooling tests (deploy rehearsal runs in CI)');
    npmTask('tooling-tests', ['run', 'knowledge:test:fast']);
  }

  if (includeTooling && files.some((f) => WORKFLOW.test(f))) {
    reasons.push('workflow changed → actionlint with shellcheck');
    tasks.push({
      name: 'workflow-lint',
      command: process.execPath,
      args: ['tools/gates/workflow-lint.mjs'],
      options: {},
    });
  }

  // Two classes can schedule the same check; run it once.
  const unique = [];
  for (const task of tasks) {
    if (!unique.some((existing) => existing.name === task.name)) unique.push(task);
  }
  return { reasons, tasks: unique };
}
