#!/usr/bin/env node
// Run ONE kind of quick check over many workspaces in one CI job.
//
//   WORKSPACES="claw-auth-service claw-chat-service ..." node tools/affected/ci-run.mjs <lint|typecheck|build>
//   node tools/affected/ci-run.mjs <lint|typecheck|build> --all     (the root npm scripts)
//
// `--all` is `npm run <kind> --workspaces --if-present`, side by side: each workspace runs its own npm
// script (for lint that is the plain lint, not the CI ratchet), at most CLAW_GATE_JOBS at once.
//
// A GitHub job pays 20 to 40 seconds of setup. Lint, typecheck and build take a
// second or two per workspace with native tools, so a job per workspace was
// almost only setup. Three limits keep a shared job honest:
//  - one kind of check per job: a lint error can never hide a type error;
//  - every workspace runs, whatever another one does;
//  - each failure is named, annotated and listed in the step summary.
// Test suites are not run here: they are long and keep one job per workspace.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';

import { extractWorkspaces } from '../lib/extractors.mjs';
import { npmInvocation } from '../lib/npm.mjs';
import { isMain, repoPath } from '../lib/repo.mjs';
import { gateJobs } from './pool.mjs';
import { sharedBuildOrder } from './shared-build.mjs';

export const KINDS = ['lint', 'typecheck', 'build'];

// invariant(ci-shape): the GitHub-hosted runner has 4 vCPU.
const CONCURRENCY = 4;

function taskFor(kind, workspace, all) {
  if (kind === 'lint' && !all) {
    return {
      args: ['tools/lint/ratchet.mjs', 'check', `--workspace=${workspace.name}`],
      command: process.execPath,
      name: workspace.name,
    };
  }
  const [command, args, options] = npmInvocation(['run', kind, `--workspace=${workspace.name}`]);
  return { args, command, name: workspace.name, options };
}

/**
 * Phases run one after another, tasks inside a phase side by side. Only a build
 * needs two: a shared package's build rewrites the dist its dependents compile
 * against, so shared packages build first, one at a time, in dependency order.
 */
export function planPhases(kind, names, workspaces, { all = false, jobs = CONCURRENCY } = {}) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown kind of check: ${kind}`);
  const byName = new Map(workspaces.map((workspace) => [workspace.name, workspace]));
  for (const name of names) {
    if (!byName.has(name)) throw new Error(`Unknown workspace: ${name}`);
  }
  const shared =
    kind === 'build' ? sharedBuildOrder(workspaces).filter((name) => names.includes(name)) : [];
  const rest = names.filter((name) => !shared.includes(name));
  const tasks = (list) => list.map((name) => taskFor(kind, byName.get(name), all));
  return [
    { concurrency: 1, tasks: tasks(shared) },
    { concurrency: jobs, tasks: tasks(rest) },
  ].filter((phase) => phase.tasks.length > 0);
}

function runTask(task) {
  return new Promise((resolve) => {
    const started = performance.now();
    const chunks = [];
    const finish = (ok, extra = '') =>
      resolve({
        name: task.name,
        ok,
        output: Buffer.concat(chunks).toString('utf8') + extra,
        seconds: (performance.now() - started) / 1000,
      });
    const child = spawn(task.command, task.args, {
      cwd: repoPath(),
      stdio: ['ignore', 'pipe', 'pipe'],
      ...task.options,
    });
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (error) => finish(false, `\n${error.message}\n`));
    child.on('close', (code) =>
      finish(code === 0, code === 0 ? '' : `\n(exit code ${String(code)})\n`),
    );
  });
}

/** Run every task, at most `concurrency` at once. A failure never stops another task. */
export async function runTasks(tasks, { concurrency, onDone = () => {} }) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const index = next;
      next += 1;
      results[index] = await runTask(tasks[index]);
      onDone(results[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
  return results;
}

function printResult(result, onActions) {
  const title = `${result.ok ? 'pass' : 'FAIL'} ${result.name} (${result.seconds.toFixed(1)}s)`;
  // A pass folds away; a failure stays open.
  const fold = onActions && result.ok;
  console.log(fold ? `::group::${title}` : `\n${title}`);
  process.stdout.write(result.output);
  if (fold) console.log('::endgroup::');
}

function report(kind, results, onActions) {
  const failed = results.filter((result) => !result.ok);
  console.log(
    `\n${kind}: ${String(results.length - failed.length)} of ${String(results.length)} workspaces passed`,
  );
  for (const { name } of failed) {
    console.log(onActions ? `::error title=${kind} failed::${name}` : `  FAIL ${name}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = results.map(
      (r) => `| ${r.name} | ${r.ok ? 'pass' : '**FAIL**'} | ${r.seconds.toFixed(1)} |`,
    );
    const lines = [
      `### ${kind}`,
      '',
      '| Workspace | Result | Seconds |',
      '| --- | --- | ---: |',
      ...rows,
      '',
    ];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  }
  return failed.length === 0;
}

async function main() {
  const kind = process.argv[2];
  const all = process.argv.includes('--all');
  const workspaces = extractWorkspaces();
  const names = all
    ? workspaces.filter(({ scripts }) => scripts.includes(kind)).map(({ name }) => name)
    : (process.env.WORKSPACES ?? '').split(/\s+/u).filter(Boolean);
  if (names.length === 0) throw new Error('WORKSPACES is empty: nothing would be checked.');
  const onActions = process.env.GITHUB_ACTIONS === 'true';
  const results = [];
  for (const phase of planPhases(kind, names, workspaces, all ? { all, jobs: gateJobs() } : {})) {
    const onDone = (result) => printResult(result, onActions);
    results.push(...(await runTasks(phase.tasks, { concurrency: phase.concurrency, onDone })));
  }
  return report(kind, results, onActions);
}

if (isMain(import.meta.url)) {
  main().then(
    (ok) => process.exit(ok ? 0 : 1),
    (error) => {
      console.error(`✖ ${error.message}`);
      process.exit(1);
    },
  );
}
