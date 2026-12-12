#!/usr/bin/env node
// slice:land - land one slice from its worktree (../claw-slices/<name>, branch slice/<name>).
//
//   1. refuse when the tree holds anything outside the slice's explicit path list
//   2. fetch origin/main
//   3. make sure a scoped QA evidence record exists
//   4. commit the listed paths through the hooks (--message-file, validated first)
//   5. rebase on origin/main, settling generated, locale and ADR-index conflicts (land-rebase.mjs)
//   6. push slice/<name> with --force-with-lease (its own branch only, never main)
//   7. open the PR (label slice, base main) and, only with CLAW_SLICE_AUTOMERGE=1, arm auto-merge
//   8. update the ledger; with --watch, wait for the PR to merge
//
// The commit comes before the rebase because git cannot rebase a dirty tree; a conflict in the
// rebase is therefore settled on the slice's own commit, which `git rebase --abort` restores
// exactly. Re-running is safe: a clean tree skips the commit, an up-to-date branch skips the
// rebase, an identical remote skips the push, an open PR is reused.
//
// Everything external goes through an injected runner (land-runner.mjs); see the tests.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { REGENERATE_COMMANDS } from './lib/generated-files.mjs';
import { LandError, createGit, statusEntries } from './lib/land-git.mjs';
import { USAGE, isListed, parseArgs, readPathList, splitCommand } from './lib/land-args.mjs';
import { STATE_LANDED_BRANCH, STATE_MERGED, STATE_PR_OPEN, ledgerSet } from './lib/land-ledger.mjs';
import { buildPrBody, validateMessage } from './lib/land-message.mjs';
import { ensurePr, findOpenPr, maybeAutoMerge } from './lib/land-pr.mjs';
import { ensureRecord, findRecord } from './lib/land-qa.mjs';
import { rebaseOnMain } from './lib/land-rebase.mjs';
import { createProcessRunner, excerpt, scrub } from './lib/land-runner.mjs';
import { watchPr } from './lib/land-watch.mjs';

const SLICE_BRANCH = /^slice\/([A-Za-z0-9][A-Za-z0-9._-]*)$/u;

/** Line-buffered, scrubbed live output for long hook runs. */
function lineSink(log) {
  let pending = '';
  return {
    onOutput(chunk) {
      pending += chunk;
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop() ?? '';
      for (const line of lines) if (line.trim() !== '') log(`  | ${line}`);
    },
    flush() {
      if (pending.trim() !== '') log(`  | ${pending}`);
      pending = '';
    },
  };
}

async function remoteSha(git, branch) {
  const out = await git.out(['ls-remote', 'origin', `refs/heads/${branch}`]);
  return out.split(/\s+/u)[0] ?? '';
}

/** Land the slice. Resolves to an exit code; throws LandError for refusals and failures. */
export async function land(opts, deps) {
  const { run, cwd, log, env } = deps;
  const git = createGit(run, cwd, deps.gitEnv ?? {});
  const regenCommands = opts.regen.length > 0 ? opts.regen.map(splitCommand) : REGENERATE_COMMANDS;

  const branch = await git.out(['rev-parse', '--abbrev-ref', 'HEAD']);
  const match = SLICE_BRANCH.exec(branch);
  if (!match) {
    throw new LandError(
      `refusing to land from branch "${branch}": run slice:land inside a slice worktree on slice/<name>`,
    );
  }
  const name = match[1];
  if (opts.name !== null && opts.name !== name) {
    throw new LandError(`--name ${opts.name} does not match the checked-out branch ${branch}`);
  }
  const ctx = { run, cwd, env, log };

  // 1. the slice's explicit paths only
  const list = readPathList(opts, deps.readFile);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/gu, '-');
  const existingRecord = findRecord(cwd, slug);
  // The slice's own QA evidence record always belongs to the slice.
  if (existingRecord !== null) list.push(existingRecord);
  const entries = await statusEntries(git);
  const outside = entries.filter((e) => !isListed(e.path, list));
  if (outside.length > 0) {
    throw new LandError(
      `refusing: ${String(outside.length)} changed or untracked file(s) are not in the slice path list:\n  ${outside
        .slice(0, 20)
        .map((e) => `${e.x}${e.y} ${e.path}`)
        .join('\n  ')}\nAdd them to --paths or remove them.`,
    );
  }

  // 2. origin/main
  log('fetching origin main');
  await git.out(['fetch', 'origin', 'main']);
  const ahead = Number(await git.out(['rev-list', '--count', 'origin/main..HEAD']));

  if (entries.length === 0 && ahead === 0) {
    const open = opts.watch ? await findOpenPr({ ...ctx, branch }) : null;
    if (open === null)
      throw new LandError(
        'nothing to land: no changes in the slice paths and no commits ahead of origin/main',
      );
    log(`nothing new to land; watching #${String(open.number)}`);
    return finish({ ...ctx, name, number: open.number, opts, deps });
  }

  // 3-4. QA record and the commit, through the hooks
  let message = null;
  if (opts.messageFile !== null) {
    message = validateMessage(readFileSync(opts.messageFile, 'utf8'));
    if (!message.ok) {
      throw new LandError(
        `commit message refused (${opts.messageFile}):\n  - ${message.problems.join('\n  - ')}`,
      );
    }
  }
  if (entries.length > 0) {
    if (message === null)
      throw new LandError('the slice has changes to commit: pass --message-file <file>');
    await commitSlice({ git, ctx, opts, deps, slug, entries, message });
  } else if (existingRecord === null && message !== null && opts.summary !== null) {
    // Work committed by hand (rules/77) but no QA record yet: add the record alone.
    await commitSlice({ git, ctx, opts, deps, slug, entries, message });
  } else {
    log('tree is clean and commits are already ahead of origin/main: skipping the commit');
    if (existingRecord === null) {
      log(
        'warning: no QA evidence record for the slice; CI rejects feat/fix commits without one. Re-run with --summary and --message-file to create it.',
      );
    }
  }

  // 5. rebase
  const rebase = await rebaseOnMain({ git, run, regenCommands, log });
  if (rebase.rebased) {
    log(
      `rebased on origin/main${rebase.notes.length > 0 ? ` (settled: ${rebase.notes.join(', ')})` : ''}${rebase.regenerated ? '; regenerated files amended into the tip' : ''}`,
    );
  } else {
    log('already based on origin/main');
  }

  // 6. push, only the slice's own branch
  const head = await git.out(['rev-parse', 'HEAD']);
  await pushBranch({ git, ctx, branch, head });
  const alreadyOpen = await findOpenPr({ ...ctx, branch });
  if (alreadyOpen === null) {
    await ledgerSet({ ...ctx, name, state: STATE_LANDED_BRANCH, script: deps.ledgerScript });
  }

  // 7. the PR
  const title =
    opts.prTitle ?? message?.header ?? (await git.out(['log', '-1', '--format=%s', 'HEAD']));
  const body = buildPrBody(message?.body ?? (await git.out(['log', '-1', '--format=%b', 'HEAD'])));
  const pr = await ensurePr({ ...ctx, branch, title, body });
  log(`${pr.created ? 'opened' : 'updated'} PR #${String(pr.number)} ${pr.url}`);
  await ledgerSet({
    ...ctx,
    name,
    state: STATE_PR_OPEN,
    pr: pr.number,
    script: deps.ledgerScript,
  });
  await maybeAutoMerge({ ...ctx, number: pr.number });

  // 8. optionally wait
  return finish({ ...ctx, name, number: pr.number, opts, deps });
}

async function commitSlice({ git, ctx, opts, deps, slug, entries, message }) {
  const { log, run, cwd, env } = ctx;
  let lanes;
  let summary = opts.summary;
  if (opts.qaFile !== null) {
    const qa = JSON.parse(readFileSync(opts.qaFile, 'utf8'));
    lanes = qa.lanes;
    summary = summary ?? qa.summary ?? null;
  }
  const qa = ensureRecord({
    cwd,
    slug,
    summary,
    lanes,
    today: deps.today,
  });
  if (qa.problems.length > 0) {
    throw new LandError(
      `QA evidence record ${qa.rel ?? '(none)'} is not valid:\n  - ${qa.problems.join('\n  - ')}`,
    );
  }
  log(qa.created ? `created QA evidence record ${qa.rel}` : `using QA evidence record ${qa.rel}`);

  const dir = mkdtempSync(join(tmpdir(), 'slice-land-msg-'));
  try {
    const messagePath = join(dir, 'COMMIT_EDITMSG');
    writeFileSync(messagePath, message.normalized);
    const lint = await run('npx', ['--no', '--', 'commitlint', '--edit', messagePath], {
      cwd,
      env,
    });
    if (lint.status !== 0) {
      throw new LandError(
        `commitlint refused the message:\n${excerpt(lint.stdout + lint.stderr, 12)}`,
      );
    }
    const paths = [
      ...new Set([...entries.map((e) => e.path), ...(qa.rel === null ? [] : [qa.rel])]),
    ];
    await git.out(['add', '--', ...paths]);
    log(`committing ${String(paths.length)} path(s) through the hooks (this can take minutes)`);
    const sink = lineSink(log);
    const commit = await git.raw(['commit', '-F', messagePath], { onOutput: sink.onOutput });
    sink.flush();
    if (commit.status !== 0) {
      throw new LandError(
        `git commit was refused by the hooks (exit ${String(commit.status)}); fix the cause and re-run slice:land. Nothing was bypassed.`,
      );
    }
    log(`committed ${await git.out(['rev-parse', '--short', 'HEAD'])}: ${message.header}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function pushBranch({ git, ctx, branch, head }) {
  const { log } = ctx;
  if (!branch.startsWith('slice/'))
    throw new LandError(`refusing to push ${branch}: only slice/* branches are pushed`);
  const remote = await remoteSha(git, branch);
  if (remote === head) {
    log(`origin/${branch} already at ${head.slice(0, 9)}, nothing to push`);
    return;
  }
  log(`pushing ${branch} (force-with-lease, own branch only)`);
  const sink = lineSink(log);
  const push = await git.raw(
    [
      'push',
      `--force-with-lease=refs/heads/${branch}:${remote}`,
      'origin',
      `HEAD:refs/heads/${branch}`,
    ],
    { onOutput: sink.onOutput },
  );
  sink.flush();
  if (push.status === 0) return;
  // A long pre-push can drop the connection after the hooks passed (exit 141): the remote is the truth.
  if ((await remoteSha(git, branch)) === head) {
    log(
      `warning: git push exited ${String(push.status)} but origin/${branch} already has ${head.slice(0, 9)}`,
    );
    return;
  }
  throw new LandError(
    `git push failed (exit ${String(push.status)}): ${excerpt(push.stderr || push.stdout, 10)}`,
  );
}

async function finish({ run, cwd, env, log, name, number, opts, deps }) {
  if (!opts.watch) return 0;
  const result = await watchPr({
    run,
    cwd,
    env,
    number,
    log,
    sleep: deps.sleep,
    now: deps.now,
    intervalMs: deps.pollIntervalMs,
    capMs: deps.watchCapMs,
  });
  if (result.code === 0)
    await ledgerSet({
      run,
      cwd,
      env,
      name,
      state: STATE_MERGED,
      pr: number,
      log,
      script: deps.ledgerScript,
    });
  return result.code;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const log = (message) => console.log(scrub(message, env));
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    console.error(`${scrub(error.message, env)}\n${USAGE}`);
    return 1;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  try {
    return await land(opts, {
      run: createProcessRunner({ baseEnv: env }),
      cwd: process.cwd(),
      env,
      log,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => Date.now(),
    });
  } catch (error) {
    console.error(`slice:land: ${scrub(error.message, env)}`);
    return error instanceof LandError ? error.code : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
