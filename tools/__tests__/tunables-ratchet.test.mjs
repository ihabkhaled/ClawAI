import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import '../lib/test-git-env.mjs';
import { REPO_ROOT } from '../lib/repo.mjs';
import {
  baselineGrowth,
  bootstrapBaseline,
  buildBaseline,
  checkFull,
  checkStaged,
  compareBaselineToRef,
  readBaselines,
} from '../tunables/ratchet.mjs';
import { analyzeText } from '../tunables/lib.mjs';

// Fixture repositories live in the OS temp dir and are initialised there; every
// git call names its cwd, and the toplevel is verified before any write.
const SYSTEM_TMP = realpathSync(tmpdir());
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const GIT_IDENTITY = [
  '-c',
  'user.name=t',
  '-c',
  'user.email=t@example.invalid',
  '-c',
  'commit.gpgsign=false',
];
const git = (root, ...args) =>
  execFileSync('git', [...GIT_IDENTITY, ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });

function fixtureRepo() {
  const root = realpathSync(mkdtempSync(join(SYSTEM_TMP, 'tunables-')));
  made.push(root);
  assert.ok(root.startsWith(SYSTEM_TMP));
  git(root, 'init', '-q');
  assert.equal(realpathSync(git(root, 'rev-parse', '--show-toplevel').trim()), root);
  return root;
}

function put(root, path, text) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

const FILE = 'apps/claw-x/src/limits.constants.ts';
const quiet = { quiet: true };
const commitAll = (root, message) => {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
};

test('bootstrap freezes legacy constants; check then passes; a new one, or a changed value, fails', () => {
  const root = fixtureRepo();
  put(root, FILE, 'export const MAX_ROWS = 5;\nexport const SESSION_TTL_MS = 60_000;\n');
  git(root, 'add', '-A');

  assert.equal(checkFull(root, quiet).ok, false);
  const report = bootstrapBaseline(root, quiet);
  assert.equal(report.frozen, 2);
  assert.equal(checkFull(root, quiet).ok, true);
  assert.deepEqual(Object.keys(readBaselines(root).get('claw-x')).sort(), [
    `${FILE}::MAX_ROWS`,
    `${FILE}::SESSION_TTL_MS`,
  ]);

  put(root, FILE, 'export const MAX_ROWS = 6;\nexport const SESSION_TTL_MS = 60_000;\n');
  const changed = checkFull(root, quiet);
  assert.equal(changed.ok, false);
  assert.match(changed.failures[0].message, /make it a registry setting|registry setting/u);

  put(
    root,
    FILE,
    'export const MAX_ROWS = 5;\nexport const SESSION_TTL_MS = 60_000;\nexport const MAX_NEW = 1;\n',
  );
  const added = checkFull(root, quiet);
  assert.deepEqual(
    added.failures.map((f) => f.finding.name),
    ['MAX_NEW'],
  );
});

test('bootstrap is deterministic: two runs write byte-identical files', () => {
  const root = fixtureRepo();
  put(root, FILE, 'export const MAX_B = 2;\nexport const MAX_A = 1;\n');
  put(root, 'apps/claw-y/src/z.ts', 'export const COOLDOWN_MS = 9;\n');
  put(root, 'packages/shared-q/src/q.ts', 'export const MAX_Q = 3;\n');
  git(root, 'add', '-A');
  const snapshot = () => {
    const dir = join(root, 'tools/tunables/baseline');
    return readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
  };
  bootstrapBaseline(root, quiet);
  const first = snapshot();
  bootstrapBaseline(root, quiet);
  assert.deepEqual(snapshot(), first);
  assert.deepEqual(
    first.map(([name]) => name),
    ['claw-x.json', 'claw-y.json', 'shared-q.json'],
  );
  const parsed = JSON.parse(first[0][1]);
  assert.deepEqual(Object.keys(parsed.entries), [`${FILE}::MAX_A`, `${FILE}::MAX_B`]);
});

test('notes and exempt names need no baseline entry', () => {
  const root = fixtureRepo();
  put(
    root,
    FILE,
    [
      '// invariant(wire): the upstream protocol fixes this frame size',
      'export const MAX_FRAME = 4096;',
      'export const MAX_OTP_DIGITS = 80;',
      'export const MS_PER_DAY = 86_400_000;',
    ].join('\n'),
  );
  git(root, 'add', '-A');
  assert.equal(bootstrapBaseline(root, quiet).frozen, 0);
  assert.equal(readdirSync(join(root, 'tools/tunables/baseline')).length, 0);
  assert.equal(checkFull(root, quiet).ok, true);
});

test('a characters limit and an unknown category fail the check until bootstrap freezes them', () => {
  const root = fixtureRepo();
  put(
    root,
    FILE,
    [
      'export const MAX_REPLY_CHARS = 800;',
      '// invariant(display): the widest title a result card can show',
      'export const MAX_TITLE_INDEX = 80;',
    ].join('\n'),
  );
  git(root, 'add', '-A');
  assert.deepEqual(
    checkFull(root, quiet).failures.map((f) => [f.finding.name, f.state]),
    [
      ['MAX_REPLY_CHARS', 'new'],
      ['MAX_TITLE_INDEX', 'invalid-note'],
    ],
  );
  assert.equal(checkStaged(root, quiet).ok, false);
  assert.equal(bootstrapBaseline(root, quiet).frozen, 2);
  assert.equal(checkFull(root, quiet).ok, true);
});

test('staged mode judges the index, not the working tree, and counts new invariant notes', () => {
  const root = fixtureRepo();
  put(root, FILE, 'export const MAX_ROWS = 5;\n');
  git(root, 'add', '-A');
  bootstrapBaseline(root, quiet);
  commitAll(root, 'base');
  assert.equal(checkStaged(root, quiet).ok, true);

  // Staged: a new tunable, so it fails. The working tree then "fixes" it, which must not matter.
  put(root, FILE, 'export const MAX_ROWS = 5;\nexport const MAX_NEW = 1;\n');
  git(root, 'add', FILE);
  put(root, FILE, 'export const MAX_ROWS = 5;\n');
  const staged = checkStaged(root, quiet);
  assert.equal(staged.ok, false);
  assert.deepEqual(
    staged.failures.map((f) => f.finding.name),
    ['MAX_NEW'],
  );

  // Staging a valid note instead passes and is counted once.
  put(
    root,
    FILE,
    'export const MAX_ROWS = 5;\n// invariant(db-column): the stored column is only varchar(1) wide\nexport const MAX_NEW = 1;\n',
  );
  git(root, 'add', FILE);
  const noted = checkStaged(root, quiet);
  assert.equal(noted.ok, true);
  assert.equal(noted.newInvariants, 1);

  // Once committed, the same note is no longer "new".
  commitAll(root, 'note');
  put(
    root,
    FILE,
    'export const MAX_ROWS = 5;\n// invariant(db-column): the stored column is only varchar(1) wide\nexport const MAX_NEW = 1;\nexport const MAX_TOUCH = 2;\n',
  );
  // MAX_TOUCH is new and un-noted, MAX_NEW is unchanged.
  git(root, 'add', FILE);
  const next = checkStaged(root, quiet);
  assert.equal(next.newInvariants, 0);
  assert.deepEqual(
    next.failures.map((f) => f.finding.name),
    ['MAX_TOUCH'],
  );
});

test('staged mode ignores files that are not candidates and unstaged files', () => {
  const root = fixtureRepo();
  put(root, 'apps/claw-x/src/__tests__/a.ts', 'export const MAX_ROWS = 5;\n');
  put(root, 'docs/a.ts', 'export const MAX_ROWS = 5;\n');
  git(root, 'add', '-A');
  put(root, FILE, 'export const MAX_ROWS = 5;\n'); // never staged
  assert.equal(checkStaged(root, quiet).ok, true);
});

test('baselineGrowth flags added and changed entries, never removals', () => {
  const previous = new Map([['claw-x', { 'a::MAX_A': '1', 'a::MAX_B': '2' }]]);
  const shrunk = new Map([['claw-x', { 'a::MAX_A': '1' }]]);
  assert.deepEqual(baselineGrowth(previous, shrunk), []);
  const grown = new Map([
    ['claw-x', { 'a::MAX_A': '1', 'a::MAX_B': '3', 'a::MAX_C': '4' }],
    ['claw-new', { 'b::MAX_D': '5' }],
  ]);
  assert.deepEqual(baselineGrowth(previous, grown), [
    'a::MAX_B changed 2 -> 3',
    'a::MAX_C was added (4)',
    'b::MAX_D was added (5)',
  ]);
});

test('check-baseline against a ref: none, ok after shrink, grew after edit, bad ref', () => {
  const root = fixtureRepo();
  put(root, FILE, 'export const MAX_ROWS = 5;\nexport const MAX_COLS = 6;\n');
  git(root, 'add', '-A');
  assert.equal(compareBaselineToRef(root, 'does-not-exist').status, 'badref');
  commitAll(root, 'no baseline yet');
  const first = git(root, 'rev-parse', 'HEAD').trim();
  assert.equal(compareBaselineToRef(root, first).status, 'none');

  bootstrapBaseline(root, quiet);
  commitAll(root, 'baseline');
  const withBaseline = git(root, 'rev-parse', 'HEAD').trim();
  assert.equal(compareBaselineToRef(root, withBaseline).status, 'ok');

  const path = join(root, 'tools/tunables/baseline/claw-x.json');
  const document = JSON.parse(readFileSync(path, 'utf8'));
  const { [`${FILE}::MAX_COLS`]: removed, ...remaining } = document.entries;
  assert.equal(removed, '6');
  document.entries = remaining;
  writeFileSync(path, JSON.stringify(document));
  assert.equal(compareBaselineToRef(root, withBaseline).status, 'ok');

  document.entries[`${FILE}::MAX_ROWS`] = '500';
  document.entries[`${FILE}::MAX_SNEAKY`] = '1';
  writeFileSync(path, JSON.stringify(document));
  const grew = compareBaselineToRef(root, withBaseline);
  assert.equal(grew.status, 'grew');
  assert.equal(grew.growth.length, 2);
});

test('check-baseline lets a stricter detector list old numbers, and still refuses new ones', () => {
  const root = fixtureRepo();
  const other = FILE.replace(/[^/]+$/u, 'other.ts');
  put(root, FILE, 'export const MAX_ROWS = 5;\nexport const MAX_OLD = 6;\n');
  git(root, 'add', '-A');
  bootstrapBaseline(root, quiet);
  const path = join(root, 'tools/tunables/baseline/claw-x.json');
  const document = JSON.parse(readFileSync(path, 'utf8'));
  // What the older, weaker detector had written: MAX_OLD stood in the file but was never listed.
  delete document.entries[`${FILE}::MAX_OLD`];
  writeFileSync(path, JSON.stringify(document));
  commitAll(root, 'baseline of the weaker detector');
  const base = git(root, 'rev-parse', 'HEAD').trim();
  const listed = (entries) => {
    writeFileSync(
      path,
      JSON.stringify({ ...document, entries: { ...document.entries, ...entries } }),
    );
    return compareBaselineToRef(root, base);
  };

  assert.equal(listed({ [`${FILE}::MAX_OLD`]: '6' }).status, 'ok');

  put(
    root,
    FILE,
    'export const MAX_ROWS = 5;\nexport const MAX_OLD = 7;\nexport const MAX_NEW = 8;\n',
  );
  put(root, other, 'export const MAX_OLD = 6;\n');
  // A new constant beside old numbers, an old one with another value, and one moved to another file.
  assert.deepEqual(
    listed({
      [`${FILE}::MAX_NEW`]: '8',
      [`${FILE}::MAX_OLD`]: '7',
      [`${other}::MAX_OLD`]: '6',
    }).growth,
    [
      `${FILE}::MAX_NEW was added (8)`,
      `${FILE}::MAX_OLD was added (7)`,
      `${other}::MAX_OLD was added (6)`,
    ],
  );
});

test('buildBaseline only ever freezes what is not exempt and not noted', () => {
  const findings = analyzeText(
    'apps/claw-x/src/a.ts',
    [
      'export const MAX_ROWS = 5;',
      'export const MAX_OTP_DIGITS = 5;',
      '// invariant(unit): seconds in a day never change',
      'export const DAY_SECONDS = 86400;',
    ].join('\n'),
  );
  const baseline = buildBaseline([{ path: 'apps/claw-x/src/a.ts', findings }]);
  assert.deepEqual(baseline.get('claw-x'), { 'apps/claw-x/src/a.ts::MAX_ROWS': '5' });
});

test('CLI: explain, usage exit code, and a staged check on a fresh process stay fast', () => {
  const cli = join(REPO_ROOT, 'tools/tunables/ratchet.mjs');
  const explain = spawnSync(
    process.execPath,
    [cli, 'explain', 'apps/claw-agent-service/src/common/constants/agent.constants.ts'],
    { encoding: 'utf8' },
  );
  assert.equal(explain.status, 0);
  assert.match(explain.stdout, /COMMAND_EXPIRY_MS = 600000/u);
  assert.equal(spawnSync(process.execPath, [cli, 'bogus'], { encoding: 'utf8' }).status, 2);

  // Speed budget: 10 realistic files, TypeScript loaded cold, in a child process.
  // CPU time of this thread, so a busy machine cannot fail a fast check.
  const root = fixtureRepo();
  const sample = readFileSync(
    join(REPO_ROOT, 'apps/claw-agent-service/src/common/constants/agent.constants.ts'),
    'utf8',
  );
  for (let i = 0; i < 10; i += 1) put(root, `apps/claw-x/src/c${i}.constants.ts`, sample);
  git(root, 'add', '-A');
  const script = `
    const m = await import(${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'tools/tunables/ratchet.mjs')).href)});
    const t = process.threadCpuUsage();
    m.checkStaged(${JSON.stringify(root)}, { quiet: true });
    const spent = process.threadCpuUsage(t);
    console.log(Math.round((spent.user + spent.system) / 1000));
  `;
  const timed = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  });
  assert.equal(timed.status, 0, timed.stderr);
  assert.ok(Number(timed.stdout) < 1500, `staged check took ${timed.stdout} ms`);
});

test('the real tree passes against the committed baseline', () => {
  const { ok, failures } = checkFull(REPO_ROOT, quiet);
  assert.equal(
    ok,
    true,
    failures
      .slice(0, 5)
      .map((f) => f.message)
      .join('\n'),
  );
});
