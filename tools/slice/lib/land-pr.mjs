// Pull request side of slice:land: find or create the PR, optionally arm auto-merge.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LandError } from './land-git.mjs';
import { excerpt, scrub } from './land-runner.mjs';

export const AUTOMERGE_ENV = 'CLAW_SLICE_AUTOMERGE';
export const AUTOMERGE_OFF_NOTE = 'auto-merge is off: ask the lead';

export function autoMergeEnabled(env) {
  return env[AUTOMERGE_ENV] === '1';
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new LandError(`could not read ${what} from gh: ${excerpt(text, 3)}`);
  }
}

/** The slice branch's open pull request, or null. */
export async function findOpenPr({ run, cwd, env, branch }) {
  const r = await run(
    'gh',
    [
      'pr',
      'list',
      '--head',
      branch,
      '--state',
      'open',
      '--json',
      'number,url,headRefOid,state',
      '--limit',
      '5',
    ],
    { cwd, env },
  );
  if (r.status !== 0) throw new LandError(`gh pr list failed: ${excerpt(r.stderr || r.stdout, 5)}`);
  const list = parseJson(r.stdout || '[]', 'the pull request list');
  return Array.isArray(list) && list.length > 0 ? list[0] : null;
}

/** Create the PR when none is open. Resolves to { number, url, created }. */
export async function ensurePr({ run, cwd, env, branch, title, body, log }) {
  const existing = await findOpenPr({ run, cwd, env, branch });
  if (existing) {
    log(`pull request #${String(existing.number)} already open, reusing it`);
    return { number: existing.number, url: existing.url, created: false };
  }
  const dir = mkdtempSync(join(tmpdir(), 'slice-land-pr-'));
  try {
    const bodyFile = join(dir, 'body.md');
    writeFileSync(bodyFile, body);
    const r = await run(
      'gh',
      [
        'pr',
        'create',
        '--label',
        'slice',
        '--base',
        'main',
        '--head',
        branch,
        '--title',
        title,
        '--body-file',
        bodyFile,
      ],
      { cwd, env },
    );
    if (r.status !== 0) {
      const why = excerpt(r.stderr || r.stdout, 6);
      const hint = /label/iu.test(why) ? '\nCreate the label once: gh label create slice' : '';
      throw new LandError(`gh pr create failed: ${why}${hint}`);
    }
    const match = /\/pull\/(\d+)/u.exec(r.stdout);
    if (!match)
      throw new LandError(`gh pr create did not print a pull request URL: ${excerpt(r.stdout, 3)}`);
    return {
      number: Number(match[1]),
      url: scrub(r.stdout).trim().split(/\s+/u).pop(),
      created: true,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Arm auto-merge only when CLAW_SLICE_AUTOMERGE=1. Returns 'armed' | 'off' | 'failed'. */
export async function maybeAutoMerge({ run, cwd, env, number, log }) {
  if (!autoMergeEnabled(env)) {
    log(AUTOMERGE_OFF_NOTE);
    return 'off';
  }
  const r = await run(
    'gh',
    ['pr', 'merge', String(number), '--auto', '--squash', '--delete-branch'],
    { cwd, env },
  );
  if (r.status !== 0) {
    log(`warning: gh pr merge --auto failed: ${excerpt(r.stderr || r.stdout, 5)}`);
    return 'failed';
  }
  log(`auto-merge armed on #${String(number)} (squash, delete branch)`);
  return 'armed';
}
