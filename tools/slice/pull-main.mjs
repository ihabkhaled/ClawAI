// `npm run main:pull` (rules/23 item 10, rules/77): bring `main` up to date with
// origin while unsaved work stays in the folder. It only fetches, moves the branch
// forward and three-way merges the files changed on both sides. It never stashes,
// resets or checks out unsaved work. Everything is computed before anything is
// written: one clash and nothing changes. The new files are prepared under
// `.git/main-pull/<time>/`; the write itself holds git's own index.lock, checks that
// no other program touched a file since, and swaps each file in whole. That folder
// keeps a copy of every unsaved file that was merged.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { HOOK_GIT_ENV } from '../lib/hook-git-env.mjs';

const BRANCH = 'main';
const GITLINK = '160000';
const REGULAR_MODES = new Set(['100644', '100755']);
const MAX_BUFFER = 256 * 1024 * 1024;
const EXECUTABLE = 0o111;
const RENAME_ATTEMPTS = 10;
const RENAME_WAIT_MS = 100;

class Refusal extends Error {}

/** The folder decides the repository, never a variable a git hook exported. */
function gitEnv(extra = {}) {
  const env = { ...process.env };
  for (const name of HOOK_GIT_ENV) Reflect.deleteProperty(env, name);
  return { ...env, ...extra };
}

function run(root, args, { input, env } = {}) {
  return spawnSync('git', args, {
    cwd: root,
    env: gitEnv(env),
    input,
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
  });
}

/** Git with raw bytes in and out; throws git's own message on an unexpected exit. */
function git(root, args, { input, env, ok = [0] } = {}) {
  const result = run(root, args, { input, env });
  if (result.error) throw result.error;
  if (!ok.includes(result.status)) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString().trim()}`);
  }
  return result.stdout;
}

const text = (root, args, options) => git(root, args, options).toString().trim();
const gitPath = (root, name) => resolve(root, text(root, ['rev-parse', '--git-path', name]));
const nulList = (buffer) => buffer.toString().split('\0').filter(Boolean);

function assertSafeToStart(root) {
  const branch = text(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: [0, 1] });
  if (branch !== BRANCH) throw new Refusal(`this folder is not on ${BRANCH}`);
  assertUnlocked(root);
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply']) {
    if (existsSync(gitPath(root, marker))) {
      throw new Refusal(`a merge or rebase is in progress (${marker})`);
    }
  }
  if (git(root, ['ls-files', '-u', '-z']).length > 0) throw new Refusal('there are unmerged files');
}

const LOCKED = 'index.lock exists: another git command is running (never delete it blindly)';

function assertUnlocked(root) {
  if (existsSync(gitPath(root, 'index.lock'))) throw new Refusal(LOCKED);
}

/** Files the incoming commits change: [{ path, before, after }] with { mode, oid } or null. */
function incoming(root, from, to) {
  const parts = nulList(
    git(root, ['diff', '--raw', '--no-renames', '--no-abbrev', '-z', from, to]),
  );
  const changes = [];
  for (let index = 0; index < parts.length; index += 2) {
    const [oldMode, newMode, oldOid, newOid] = parts[index].slice(1).split(' ');
    changes.push({
      path: parts[index + 1],
      before: oldMode === '000000' ? null : { mode: oldMode, oid: oldOid },
      after: newMode === '000000' ? null : { mode: newMode, oid: newOid },
    });
  }
  return changes;
}

function indexEntries(root) {
  const entries = new Map();
  for (const line of nulList(git(root, ['ls-files', '-s', '-z']))) {
    const tab = line.indexOf('\t');
    const [mode, oid] = line.slice(0, tab).split(' ');
    entries.set(line.slice(tab + 1), { mode, oid });
  }
  return entries;
}

const same = (left, right) =>
  left === right || (left?.oid === right?.oid && left?.mode === right?.mode);

const toLf = (bytes) => Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
const toCrlf = (bytes) =>
  Buffer.from(toLf(bytes).toString('latin1').replaceAll('\n', '\r\n'), 'latin1');

/** 'crlf', 'lf', or 'mixed' when a file has both. */
function lineEnds(bytes) {
  const source = bytes.toString('latin1');
  if (!source.includes('\r\n')) return 'lf';
  return /(?<!\r)\n/u.test(source) ? 'mixed' : 'crlf';
}

/**
 * Three-way merge that keeps the line ends of `ours`; null when the two sides clash
 * or a file is binary. With mixed line ends `ours` is merged as it is: its CRLF lines
 * then count as local changes, so a clash is possible but no line end is rewritten.
 */
function mergeThree(root, scratch, base, ours, theirs) {
  if (ours.equals(theirs) || theirs.equals(base)) return ours;
  if (ours.equals(base)) return theirs;
  if ([ours, base, theirs].some((bytes) => bytes.includes(0))) return null;
  const ends = lineEnds(ours);
  const restore = ends === 'crlf' ? toCrlf : (bytes) => bytes;
  const [mine, old, their] = [ends === 'mixed' ? ours : toLf(ours), toLf(base), toLf(theirs)];
  if (mine.equals(their) || their.equals(old)) return ours;
  if (mine.equals(old)) return restore(their);
  const files = [mine, old, their].map((bytes, index) => {
    const file = join(scratch, `merge-${index}`);
    writeFileSync(file, bytes);
    return file;
  });
  const result = run(root, ['merge-file', '-p', ...files]);
  return result.status === 0 ? restore(result.stdout) : null;
}

/**
 * True when `ours` is the incoming text plus added lines: work taken from this folder came
 * back through main and was edited further meanwhile. Git cannot see that, its common
 * ancestor is older. An added line that the incoming change removed makes it false: keeping
 * it would silently undo that removal.
 */
function holdsIncoming(base, ours, theirs) {
  if ([base, ours, theirs].some((bytes) => bytes.includes(0))) return false;
  const [old, mine, their] = [base, ours, theirs].map((b) =>
    toLf(b).toString('latin1').split('\n'),
  );
  let next = 0;
  const added = new Set();
  for (const line of mine) {
    if (next < their.length && line === their[next]) next += 1;
    else added.add(line);
  }
  if (next < their.length) return false;
  const left = new Map();
  for (const line of old) left.set(line, (left.get(line) ?? 0) + 1);
  for (const line of their) left.set(line, (left.get(line) ?? 0) - 1);
  return [...added].every((line) => (left.get(line) ?? 0) <= 0);
}

const blob = (root, entry) =>
  entry ? git(root, ['cat-file', 'blob', entry.oid]) : Buffer.alloc(0);
const store = (root, bytes) =>
  text(root, ['hash-object', '-w', '--stdin', '--no-filters'], { input: bytes });

function statOrNull(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

/** What is at a path now: null, 'folder', a link's target, or the bytes of a file. */
function contentAt(path) {
  const stat = statOrNull(path);
  if (stat === null) return null;
  if (stat.isSymbolicLink()) return { link: readlinkSync(path) };
  return stat.isFile() ? readFileSync(path) : 'folder';
}

function sameContent(left, right) {
  if (Buffer.isBuffer(left) && Buffer.isBuffer(right)) return left.equals(right);
  return left === right || (left?.link !== undefined && left.link === right?.link);
}

/**
 * True when `path` is on disk only as an incoming deletion under another letter case
 * (Windows, macOS). On a case-sensitive disk the two are different files, and the one
 * here is somebody's work.
 */
function isDeletedTwin(root, path, deleted) {
  const twin = deleted.get(path.toLowerCase());
  if (twin === undefined) return false;
  const [here, there] = [path, twin].map((name) =>
    lstatSync(join(root, name), { bigint: true, throwIfNoEntry: false }),
  );
  return here !== undefined && here.ino === there?.ino && here.dev === there.dev;
}

/** A file sits where an incoming file needs a folder, and that file is not being deleted. */
function blockedByFile(root, path, deleted) {
  const parts = path.split('/');
  return parts.slice(0, -1).some((_, index) => {
    const parent = parts.slice(0, index + 1).join('/');
    const stat = statOrNull(join(root, parent));
    return stat !== null && !stat.isDirectory() && !isDeletedTwin(root, parent, deleted);
  });
}

/**
 * Paths whose working file is exactly what is staged, read from the files themselves:
 * `git diff` stays silent about files marked assume-unchanged or skip-worktree.
 */
function cleanPaths(root, changes, index) {
  const files = changes
    .map(({ path }) => path)
    .filter((path) => {
      const regular = REGULAR_MODES.has(index.get(path)?.mode) && !path.includes('\n');
      return regular && statOrNull(join(root, path))?.isFile() === true;
    });
  if (files.length === 0) return new Set();
  const input = files.map((path) => `${path}\n`).join('');
  const hashes = text(root, ['hash-object', '--stdin-paths'], { input }).split('\n');
  return new Set(files.filter((path, at) => hashes[at] === index.get(path).oid));
}

/** The index entry after the move, keeping what was staged; null means a clash. */
function planIndex(root, scratch, change, staged) {
  const { before, after } = change;
  if (same(staged, before) || same(staged, after)) return { entry: after };
  const regular = [before, after, staged].every((e) => e && REGULAR_MODES.has(e.mode));
  if (!regular) return null;
  const merged = mergeThree(
    root,
    scratch,
    blob(root, before),
    blob(root, staged),
    blob(root, after),
  );
  if (merged === null) return null;
  return { entry: { mode: after.mode, oid: store(root, merged) } };
}

/**
 * What to do with the working file: 'take' (no local change, git's version is written),
 * 'keep' (already right), 'newer' (left alone: it holds the incoming text), { bytes } (merged); null means a clash. `found` is what was at
 * the path when this was decided.
 */
function planFile(root, scratch, change, context) {
  const { path, before, after, staged, found } = change;
  const { clean, deleted } = context;
  if ([before, after].some((e) => e?.mode === GITLINK)) return 'keep';
  if (after && blockedByFile(root, path, deleted)) return null;
  if (found === null) {
    if (!after) return 'keep';
    return before ? null : 'take';
  }
  if (found === 'folder') return null;
  if (found.link !== undefined) {
    return staged && found.link === blob(root, staged).toString() ? 'take' : null;
  }
  if (staged && clean.has(path)) {
    if (same(staged, before)) return 'take';
    if (same(staged, after)) return 'keep';
  }
  if (!after) return null;
  const theirs = blob(root, after);
  if (toLf(found).equals(toLf(theirs))) return 'keep';
  const base = blob(root, before);
  const bytes = before ? mergeThree(root, scratch, base, found, theirs) : null;
  if (bytes !== null) return { bytes };
  return holdsIncoming(base, found, theirs) ? 'newer' : null;
}

function plan(root, scratch, changes) {
  const index = indexEntries(root);
  const deleted = new Map(
    changes.filter((c) => !c.after).map((c) => [c.path.toLowerCase(), c.path]),
  );
  // Read before the clean check, so an edit between the two is seen as an edit.
  const read = changes.map((change) => {
    const staged = index.get(change.path) ?? null;
    const twin = !staged && !change.before && isDeletedTwin(root, change.path, deleted);
    return { ...change, staged, twin, found: twin ? null : contentAt(join(root, change.path)) };
  });
  const context = { deleted, clean: cleanPaths(root, changes, index) };
  const steps = [];
  const clashes = [];
  for (const change of read) {
    const nextIndex = planIndex(root, scratch, change, change.staged);
    const file = planFile(root, scratch, change, context);
    if (nextIndex === null || file === null) clashes.push(change.path);
    else steps.push({ ...change, entry: nextIndex.entry, file });
  }
  if (clashes.length > 0) {
    throw new Refusal(`these files clash with incoming changes:\n  ${clashes.join('\n  ')}`);
  }
  return steps;
}

function pause(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/** Windows refuses a rename for a moment while an editor or a scanner has the file open. */
function replaceFile(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (attempt === RENAME_ATTEMPTS || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        throw error;
      }
      pause(RENAME_WAIT_MS);
    }
  }
}

/** Every new file, complete, under `<work>/incoming`, and a copy of each unsaved one. */
function prepareFiles(root, work, steps, env) {
  const taken = steps.filter((step) => step.file === 'take' && step.entry);
  mkdirSync(join(work, 'incoming'), { recursive: true });
  if (taken.length > 0) {
    const prefix = `${join(work, 'incoming').replaceAll('\\', '/')}/`;
    git(root, ['checkout-index', '-f', '-z', '--stdin', `--prefix=${prefix}`], {
      env,
      input: taken.map((step) => `${step.path}\0`).join(''),
    });
  }
  for (const { path, file, found, after } of steps) {
    if (!file.bytes) continue;
    for (const [folder, bytes] of [
      ['unsaved', found],
      ['incoming', file.bytes],
    ]) {
      mkdirSync(dirname(join(work, folder, path)), { recursive: true });
      writeFileSync(join(work, folder, path), bytes);
    }
    const mode = lstatSync(join(root, path)).mode | (after.mode === '100755' ? EXECUTABLE : 0);
    chmodSync(join(work, 'incoming', path), mode);
  }
}

function assertUntouched(root, steps) {
  const index = indexEntries(root);
  const moved = steps.filter(
    ({ path, staged, twin, file, found }) =>
      !same(index.get(path) ?? null, staged) ||
      (file !== 'keep' && !twin && !sameContent(contentAt(join(root, path)), found)),
  );
  if (moved.length > 0) {
    throw new Refusal(
      `changed by another program while this ran, run it again:\n  ${moved
        .map(({ path }) => path)
        .join('\n  ')}`,
    );
  }
}

/** Swaps the files in; returns those that could not be, each still as it was found. */
function writeFiles(root, work, steps) {
  const failed = [];
  const attempt = (step, act) => {
    try {
      if (!sameContent(contentAt(join(root, step.path)), step.found)) throw new Error('edited');
      act(join(root, step.path));
    } catch {
      failed.push(step.path);
    }
  };
  const changing = steps.filter(({ file }) => file === 'take' || file.bytes);
  // Deletions first: a rename that only changes letter case is one file on Windows.
  for (const step of changing.filter(({ entry }) => !entry)) attempt(step, (path) => rmSync(path));
  for (const step of changing.filter(({ entry }) => entry)) {
    attempt(step, (path) => {
      mkdirSync(dirname(path), { recursive: true });
      replaceFile(join(work, 'incoming', step.path), path);
    });
  }
  return failed;
}

/** Holds index.lock from the last check to the end, so no git command can run in between. */
function apply(root, work, from, to, steps) {
  const index = gitPath(root, 'index');
  const lock = `${index}.lock`;
  try {
    copyFileSync(index, lock, constants.COPYFILE_EXCL);
  } catch (error) {
    throw error.code === 'EEXIST' ? new Refusal(LOCKED) : error;
  }
  const env = { GIT_INDEX_FILE: lock };
  let moved = false;
  try {
    const info = steps.map(({ path, before, entry }) =>
      entry
        ? `${entry.mode} ${entry.oid}\t${path}\0`
        : `0 ${'0'.repeat(before.oid.length)}\t${path}\0`,
    );
    git(root, ['update-index', '-z', '--index-info'], { env, input: info.join('') });
    prepareFiles(root, work, steps, env);
    assertUntouched(root, steps);
    git(root, ['update-ref', '-m', 'main:pull: fast-forward', `refs/heads/${BRANCH}`, to, from]);
    moved = true;
    replaceFile(lock, index);
  } catch (error) {
    if (moved) git(root, ['update-ref', '-m', 'main:pull: undo', `refs/heads/${BRANCH}`, from, to]);
    rmSync(lock, { force: true });
    throw error;
  }
  return writeFiles(root, work, steps);
}

/**
 * Returns the message to print; throws Refusal when nothing was changed. `onPlanned` runs
 * between the plan and the write (the tests change files there).
 */
export function pullMain(repo = process.cwd(), { onPlanned = () => {} } = {}) {
  const root = text(repo, ['rev-parse', '--show-toplevel']);
  assertSafeToStart(root);
  git(root, ['fetch', '--quiet', 'origin', BRANCH]);
  const from = text(root, ['rev-parse', 'HEAD']);
  const to = text(root, ['rev-parse', `refs/remotes/origin/${BRANCH}`]);
  const counts = text(root, ['rev-list', '--left-right', '--count', `${from}...${to}`]);
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  if (behind === 0) return `main:pull: up to date with origin/${BRANCH} (${ahead} unpushed)`;
  if (ahead > 0) {
    throw new Refusal(
      `${BRANCH} has ${ahead} local commit(s) and origin has ${behind}: not a fast-forward`,
    );
  }
  const stamp = new Date().toISOString().replaceAll(/[:.]/gu, '-');
  const work = join(gitPath(root, 'main-pull'), `${stamp}-${process.pid}`);
  mkdirSync(work, { recursive: true });
  let steps;
  let failed;
  try {
    steps = plan(root, work, incoming(root, from, to));
    onPlanned();
    failed = apply(root, work, from, to, steps);
  } catch (error) {
    rmSync(work, { recursive: true, force: true });
    throw error;
  }
  if (failed.length > 0) {
    throw new Error(
      `main moved to ${to.slice(0, 10)}, but these files were in use or edited at that moment and are still as they were:\n  ${failed.join('\n  ')}\nTheir new version is in ${join(work, 'incoming')} (a file missing there was deleted by origin). Bring each one up to date before the next commit, or that commit takes the incoming change back.`,
    );
  }
  const merged = steps.filter((step) => step.file.bytes);
  for (const name of ['incoming', 'merge-0', 'merge-1', 'merge-2']) {
    rmSync(join(work, name), { recursive: true, force: true });
  }
  if (merged.length === 0) rmSync(work, { recursive: true, force: true });
  const lines = merged.map((step) => `\n  merged ${step.path}`);
  for (const { path } of steps.filter((step) => step.file === 'newer')) {
    lines.push(`\n  kept ${path} (it already holds the incoming text, plus your lines)`);
  }
  if (merged.length > 0) lines.push(`\n  your versions from before: ${join(work, 'unsaved')}`);
  return `main:pull: moved ${behind} commit(s) forward, ${steps.length} file(s)${lines.join('')}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const flag = process.argv.indexOf('--repo');
  try {
    process.stdout.write(`${pullMain(flag === -1 ? undefined : process.argv[flag + 1])}\n`);
  } catch (error) {
    process.stderr.write(
      `main:pull: ${error instanceof Refusal ? 'refused, nothing changed: ' : ''}${error.message}\n`,
    );
    process.exitCode = 1;
  }
}
