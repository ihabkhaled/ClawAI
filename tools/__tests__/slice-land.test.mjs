// slice:land - real git in temporary repositories (a bare origin, a slice clone, a second clone
// that moves main), a fake gh/npx/node, and an injected clock. Nothing touches the network or the
// real repository.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import '../lib/test-git-env.mjs';
import { validateRecord } from '../qa/evidence-lib.mjs';
import { land } from '../slice/land.mjs';
import {
  classifyConflict,
  resolveCountOnly,
  resolveUnion,
  unionHunk,
} from '../slice/lib/generated-files.mjs';
import {
  USAGE,
  isListed,
  normalizePath,
  parseArgs,
  readPathList,
  splitCommand,
} from '../slice/lib/land-args.mjs';
import { LandError } from '../slice/lib/land-git.mjs';
import { CO_AUTHOR, PR_FOOTER, buildPrBody, validateMessage } from '../slice/lib/land-message.mjs';
import { ensureRecord, renderRecord } from '../slice/lib/land-qa.mjs';
import { createProcessRunner, scrub } from '../slice/lib/land-runner.mjs';
import { watchPr } from '../slice/lib/land-watch.mjs';

// Token-shaped strings are built at run time so no secret-shaped literal sits in the source.
const FAKE_PAT = `gh${'p'}_${'A1b2C3d4'.repeat(5)}`;
const FAKE_BEARER = `Bearer ${'abcDEF123456'.repeat(3)}`;

const BASE_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: join(tmpdir(), 'slice-land-empty-gitconfig'),
  GIT_AUTHOR_NAME: 'Slice Test',
  GIT_AUTHOR_EMAIL: 'slice@example.test',
  GIT_COMMITTER_NAME: 'Slice Test',
  GIT_COMMITTER_EMAIL: 'slice@example.test',
  GIT_TERMINAL_PROMPT: '0',
};
writeFileSync(BASE_ENV.GIT_CONFIG_GLOBAL, '');

function sh(cwd, ...args) {
  return execFileSync('git', args, { cwd, env: BASE_ENV, encoding: 'utf8' }).trim();
}

function put(dir, rel, content) {
  const abs = join(dir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');

function commitAll(dir, message) {
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', message);
}

function configure(dir) {
  sh(dir, 'config', 'core.autocrlf', 'false');
  sh(dir, 'config', 'commit.gpgsign', 'false');
  sh(dir, 'config', 'user.name', 'Slice Test');
  sh(dir, 'config', 'user.email', 'slice@example.test');
}

/** A bare origin with `base` committed on main, a slice clone on slice/demo, a second clone. */
function makeRepos(base = { 'README.md': 'hello\n' }) {
  const root = mkdtempSync(join(tmpdir(), 'slice-land-test-'));
  const origin = join(root, 'origin.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', origin);
  const seed = join(root, 'seed');
  sh(root, 'init', '-q', '-b', 'main', seed);
  configure(seed);
  for (const [rel, content] of Object.entries(base)) put(seed, rel, content);
  commitAll(seed, 'chore: seed');
  sh(seed, 'remote', 'add', 'origin', origin);
  sh(seed, 'push', '-q', 'origin', 'main');
  const slice = join(root, 'claw-slices', 'demo');
  mkdirSync(dirname(slice), { recursive: true });
  sh(root, 'clone', '-q', origin, slice);
  configure(slice);
  sh(slice, 'checkout', '-q', '-b', 'slice/demo');
  const other = join(root, 'other');
  sh(root, 'clone', '-q', origin, other);
  configure(other);
  const pushToMain = (files, message = 'chore: move main') => {
    sh(other, 'pull', '-q', 'origin', 'main');
    for (const [rel, content] of Object.entries(files)) put(other, rel, content);
    commitAll(other, message);
    sh(other, 'push', '-q', 'origin', 'HEAD:main');
  };
  return {
    root,
    origin,
    slice,
    other,
    pushToMain,
    remoteBranch: () =>
      sh(root, '--git-dir', origin, 'rev-parse', '--verify', '-q', 'refs/heads/slice/demo'),
    hasRemoteBranch: () => sh(root, '--git-dir', origin, 'branch', '--list', 'slice/demo') !== '',
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function goodMessage(header = 'feat(slice): add the demo feature') {
  return `${header}\n\nAdds the demo feature behind the slice workflow.\n\nDocs: none — slice demo changes no hand-written doc\n\n${CO_AUTHOR}\n`;
}

function writeMessage(repos, text = goodMessage()) {
  const file = join(repos.root, 'message.txt');
  writeFileSync(file, text);
  return file;
}

/** Fake gh with a scripted PR and check history. */
function makeGh() {
  const gh = {
    calls: [],
    prs: [],
    created: [],
    merges: [],
    nextNumber: 7,
    prState: 'OPEN',
    checks: [[]],
    logs: 'Error: first failing line\nsecond line',
    handler(args) {
      gh.calls.push(args);
      const [a, b] = args;
      const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
      if (a === 'pr' && b === 'list') return ok(JSON.stringify(gh.prs));
      if (a === 'pr' && b === 'create') {
        const bodyFile = args[args.indexOf('--body-file') + 1];
        const number = gh.nextNumber++;
        gh.created.push({
          args,
          title: args[args.indexOf('--title') + 1],
          body: readFileSync(bodyFile, 'utf8'),
        });
        gh.prs.push({
          number,
          url: `https://github.com/acme/claw/pull/${String(number)}`,
          state: 'OPEN',
        });
        return ok(`https://github.com/acme/claw/pull/${String(number)}\n`);
      }
      if (a === 'pr' && b === 'merge') {
        gh.merges.push(args);
        return ok();
      }
      if (a === 'pr' && b === 'view')
        return ok(JSON.stringify({ state: gh.prState, mergedAt: null }));
      if (a === 'pr' && b === 'checks') {
        const next = gh.checks.length > 1 ? gh.checks.shift() : gh.checks[0];
        return {
          status: next.some((c) => c.bucket === 'pending') ? 8 : 0,
          stdout: JSON.stringify(next),
          stderr: '',
        };
      }
      if (a === 'run' && b === 'view') return ok(gh.logs);
      return { status: 1, stdout: '', stderr: `unexpected gh ${args.join(' ')}` };
    },
  };
  return gh;
}

function makeDeps(repos, overrides = {}) {
  const gh = overrides.gh ?? makeGh();
  const calls = [];
  const logs = [];
  const ledger = [];
  const node = overrides.node ?? (() => ({ status: 0, stdout: '', stderr: '' }));
  const npx = overrides.npx ?? (() => ({ status: 0, stdout: '', stderr: '' }));
  const real = createProcessRunner({ baseEnv: BASE_ENV });
  const run = async (command, args, options = {}) => {
    calls.push({ command, args });
    if (command === 'git') {
      if (overrides.git) {
        const answered = await overrides.git(args, options, real);
        if (answered) return answered;
      }
      return real(command, args, options);
    }
    if (command === 'gh') return gh.handler(args);
    if (command === 'npx') return npx(args, options);
    if (command === 'node') {
      if (args[0]?.endsWith('ledger.mjs')) {
        ledger.push(args.slice(1));
        return { status: 0, stdout: '', stderr: '' };
      }
      return node(args, options);
    }
    throw new Error(`unexpected command ${command}`);
  };
  let clock = 0;
  const sleeps = [];
  const deps = {
    run,
    cwd: repos.slice,
    env: overrides.env ?? {},
    log: (m) => logs.push(m),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    today: '2026-12-12',
    ledgerScript: join(repos.root, 'ledger.mjs'),
    ...(overrides.deps ?? {}),
  };
  return { deps, gh, calls, logs, ledger, sleeps };
}

function optsFor(repos, extra = {}) {
  return parseArgs([
    '--paths',
    extra.paths ?? 'src/feature.txt',
    '--message-file',
    extra.messageFile ?? writeMessage(repos),
    '--summary',
    'the demo feature under src/feature.txt',
    ...(extra.regen ?? []).flatMap((r) => ['--regen', r]),
    ...(extra.watch ? ['--watch'] : []),
  ]);
}

async function attempt(opts, deps) {
  try {
    return { code: await land(opts, deps) };
  } catch (error) {
    if (error instanceof LandError) return { code: error.code, error };
    throw error;
  }
}

const cleanState = (repos) => {
  assert.equal(sh(repos.slice, 'status', '--porcelain'), '', 'worktree is clean');
  assert.equal(
    existsSync(join(repos.slice, '.git', 'rebase-merge')),
    false,
    'no rebase in progress',
  );
  assert.equal(
    existsSync(join(repos.slice, '.git', 'rebase-apply')),
    false,
    'no rebase in progress',
  );
};

test('clean land: commit, QA record, push, PR, ledger, auto-merge stays off', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps, gh, ledger, logs } = makeDeps(repos);
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 0, result.error?.message);

    const head = sh(repos.slice, 'rev-parse', 'HEAD');
    assert.equal(repos.remoteBranch(), head, 'slice branch pushed');
    assert.equal(sh(repos.slice, 'log', '-1', '--format=%s'), 'feat(slice): add the demo feature');
    const files = sh(repos.slice, 'show', '--name-only', '--format=', 'HEAD').split('\n');
    assert.deepEqual(files.sort(), ['docs/qa-evidence/2026-12-12-demo.md', 'src/feature.txt']);

    const record = read(repos.slice, 'docs/qa-evidence/2026-12-12-demo.md');
    assert.deepEqual(validateRecord(record), []);
    assert.match(record, /^Verdict: PARTIAL$/mu);
    assert.match(record, /slice changed the demo feature under src\/feature\.txt/u);

    assert.equal(gh.created.length, 1);
    const create = gh.created[0];
    for (const [flag, value] of [
      ['--label', 'slice'],
      ['--base', 'main'],
      ['--head', 'slice/demo'],
    ]) {
      assert.equal(create.args[create.args.indexOf(flag) + 1], value);
    }
    assert.equal(create.title, 'feat(slice): add the demo feature');
    assert.ok(
      create.body.trimEnd().endsWith(PR_FOOTER),
      'PR body ends with the generated-with line',
    );
    assert.ok(
      !create.body.includes('Co-Authored-By'),
      'attribution line is for commits, not the PR body',
    );

    assert.deepEqual(ledger[0], ['set', 'demo', '--state', 'LANDED_BRANCH']);
    assert.deepEqual(ledger[1], ['set', 'demo', '--state', 'PR_OPEN', '--pr', '7']);
    assert.equal(gh.merges.length, 0);
    assert.ok(logs.some((l) => l.includes('auto-merge is off: ask the lead')));
  } finally {
    repos.cleanup();
  }
});

test('auto-merge is armed only with CLAW_SLICE_AUTOMERGE=1', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps, gh } = makeDeps(repos, { env: { CLAW_SLICE_AUTOMERGE: '1' } });
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.deepEqual(gh.merges, [['pr', 'merge', '7', '--auto', '--squash', '--delete-branch']]);
  } finally {
    repos.cleanup();
  }
});

test('a moved main without conflicts rebases and lands', async () => {
  const repos = makeRepos();
  try {
    repos.pushToMain({ 'docs/other.md': 'other\n' });
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.equal(
      sh(repos.slice, 'merge-base', '--is-ancestor', 'origin/main', 'HEAD') === '',
      true,
    );
    assert.equal(repos.remoteBranch(), sh(repos.slice, 'rev-parse', 'HEAD'));
  } finally {
    repos.cleanup();
  }
});

test('generated-file conflict: origin/main wins, then the knowledge build regenerates and amends', async () => {
  const repos = makeRepos({ 'README.md': 'x\n', '.ai/manifests/services.json': '{"v":0}\n' });
  try {
    repos.pushToMain({ '.ai/manifests/services.json': '{"v":1}\n' });
    put(repos.slice, '.ai/manifests/services.json', '{"v":2}\n');
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const regenerated = [];
    const { deps } = makeDeps(repos, {
      node: (args, options) => {
        regenerated.push(args);
        put(options.cwd, '.ai/manifests/services.json', '{"v":3}\n');
        return { status: 0, stdout: '', stderr: '' };
      },
    });
    const opts = optsFor(repos, {
      paths: '.ai/manifests/services.json,src/feature.txt',
      regen: ['node tools/knowledge/build.mjs'],
    });
    const result = await attempt(opts, deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.deepEqual(regenerated, [['tools/knowledge/build.mjs']]);
    assert.equal(read(repos.slice, '.ai/manifests/services.json'), '{"v":3}\n');
    assert.equal(
      sh(repos.slice, 'rev-list', '--count', 'origin/main..HEAD'),
      '1',
      'regeneration was amended, not stacked',
    );
    assert.equal(sh(repos.slice, 'show', 'HEAD:.ai/manifests/services.json'), '{"v":3}');
    assert.equal(repos.remoteBranch(), sh(repos.slice, 'rev-parse', 'HEAD'));
    cleanState(repos);
  } finally {
    repos.cleanup();
  }
});

test('locale dictionaries merge by union and de-duplicate identical lines', async () => {
  const locale = 'apps/claw-frontend/src/lib/i18n/locales/en.ts';
  const repos = makeRepos({ 'README.md': 'x\n', [locale]: 'export const EN = {\n  a: 1,\n};\n' });
  try {
    repos.pushToMain({ [locale]: 'export const EN = {\n  a: 1,\n  b: 2,\n  d: 4,\n};\n' });
    put(repos.slice, locale, 'export const EN = {\n  a: 1,\n  c: 3,\n  d: 4,\n};\n');
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: locale }), deps);
    assert.equal(result.code, 0, result.error?.message);
    const merged = read(repos.slice, locale);
    for (const key of ['a: 1', 'b: 2', 'c: 3', 'd: 4']) {
      assert.equal(merged.split(key).length - 1, 1, `${key} appears exactly once`);
    }
    assert.ok(!merged.includes('<<<<<<<'), 'no conflict markers left');
    cleanState(repos);
  } finally {
    repos.cleanup();
  }
});

test('ADR index rows from two slices are kept and sorted by number', async () => {
  const index = 'docs/13-adr/adr-index.md';
  const repos = makeRepos({ 'README.md': 'x\n', [index]: '# Index\n| 1 | one |\n' });
  try {
    repos.pushToMain({ [index]: '# Index\n| 1 | one |\n| 3 | three |\n' });
    put(repos.slice, index, '# Index\n| 1 | one |\n| 2 | two |\n');
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: index }), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.equal(read(repos.slice, index), '# Index\n| 1 | one |\n| 2 | two |\n| 3 | three |\n');
  } finally {
    repos.cleanup();
  }
});

test('an ADR number collision stops the land and aborts the rebase', async () => {
  const index = 'docs/13-adr/adr-index.md';
  const repos = makeRepos({ 'README.md': 'x\n', [index]: '# Index\n| 1 | one |\n' });
  try {
    repos.pushToMain({ [index]: '# Index\n| 1 | one |\n| 2 | theirs |\n' });
    put(repos.slice, index, '# Index\n| 1 | one |\n| 2 | mine |\n');
    const { deps, gh } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: index }), deps);
    assert.equal(result.code, 2);
    assert.match(result.error.message, /adr-index\.md/u);
    assert.match(result.error.message, /ADR number 2/u);
    cleanState(repos);
    assert.equal(repos.hasRemoteBranch(), false);
    assert.equal(gh.created.length, 0);
  } finally {
    repos.cleanup();
  }
});

test('a lockfile conflict stops with "lockfile slice must run alone" and restores the tree', async () => {
  const repos = makeRepos({ 'README.md': 'x\n', 'package-lock.json': '{"v":0}\n' });
  try {
    repos.pushToMain({ 'package-lock.json': '{"v":1}\n' });
    put(repos.slice, 'package-lock.json', '{"v":2}\n');
    const { deps, gh, ledger } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: 'package-lock.json' }), deps);
    assert.equal(result.code, 2);
    assert.match(result.error.message, /lockfile slice must run alone/u);
    cleanState(repos);
    assert.equal(read(repos.slice, 'package-lock.json'), '{"v":2}\n', 'slice commit restored');
    assert.equal(repos.hasRemoteBranch(), false, 'nothing pushed');
    assert.equal(gh.created.length, 0);
    assert.equal(ledger.length, 0);
  } finally {
    repos.cleanup();
  }
});

test('any other conflict aborts the rebase, exits 2 and lists the files', async () => {
  const repos = makeRepos({ 'README.md': 'x\n', 'src/a.txt': 'base\n', 'src/b.txt': 'base\n' });
  try {
    repos.pushToMain({ 'src/a.txt': 'main a\n', 'src/b.txt': 'main b\n' });
    put(repos.slice, 'src/a.txt', 'slice a\n');
    put(repos.slice, 'src/b.txt', 'slice b\n');
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: 'src/a.txt,src/b.txt' }), deps);
    assert.equal(result.code, 2);
    assert.match(result.error.message, /src\/a\.txt/u);
    assert.match(result.error.message, /src\/b\.txt/u);
    cleanState(repos);
    assert.equal(repos.hasRemoteBranch(), false);
  } finally {
    repos.cleanup();
  }
});

test('a prose conflict in a doc with count fragments is not settled automatically', async () => {
  const doc = 'context/testing-map.md';
  const repos = makeRepos({
    'README.md': 'x\n',
    [doc]: 'Total <!-- count:specFiles -->10<!-- /count -->\nprose\n',
  });
  try {
    repos.pushToMain({ [doc]: 'Total <!-- count:specFiles -->11<!-- /count -->\nmain prose\n' });
    put(repos.slice, doc, 'Total <!-- count:specFiles -->12<!-- /count -->\nslice prose\n');
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos, { paths: doc }), deps);
    assert.equal(result.code, 2);
    assert.match(result.error.message, /testing-map\.md/u);
    cleanState(repos);
  } finally {
    repos.cleanup();
  }
});

test('bad commit messages are refused before anything is committed', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const before = sh(repos.slice, 'rev-parse', 'HEAD');
    const longHeader = `feat(slice): ${'x'.repeat(100)}`;
    const cases = {
      'header over 100': goodMessage(longHeader),
      'no Docs trailer': `feat: ok thing\n\nbody\n\n${CO_AUTHOR}\n`,
      'bare Docs none': `feat: ok thing\n\nDocs: none\n\n${CO_AUTHOR}\n`,
      'no attribution line': 'feat: ok thing\n\nDocs: none — nothing documents this change\n',
      'body line over 200': `feat: ok thing\n\n${'y'.repeat(201)}\n\nDocs: none — nothing documents this change\n\n${CO_AUTHOR}\n`,
      'unknown type': goodMessage('wip: half done'),
    };
    for (const [label, text] of Object.entries(cases)) {
      const { deps, gh } = makeDeps(repos);
      const result = await attempt(
        optsFor(repos, { messageFile: writeMessage(repos, text) }),
        deps,
      );
      assert.equal(result.code, 1, label);
      assert.match(result.error.message, /commit message refused/u, label);
      assert.equal(sh(repos.slice, 'rev-parse', 'HEAD'), before, `${label}: nothing committed`);
      assert.equal(gh.calls.length, 0, `${label}: gh untouched`);
    }
    assert.equal(repos.hasRemoteBranch(), false);
  } finally {
    repos.cleanup();
  }
});

test('a commitlint refusal stops the commit', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const before = sh(repos.slice, 'rev-parse', 'HEAD');
    const { deps, calls } = makeDeps(repos, {
      npx: () => ({ status: 1, stdout: 'subject may not be empty', stderr: '' }),
    });
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 1);
    assert.match(result.error.message, /commitlint refused/u);
    assert.equal(sh(repos.slice, 'rev-parse', 'HEAD'), before);
    assert.deepEqual(calls.find((c) => c.command === 'npx').args.slice(0, 3), [
      '--no',
      '--',
      'commitlint',
    ]);
  } finally {
    repos.cleanup();
  }
});

test('an untracked or modified file outside the path list is refused', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    put(repos.slice, 'junk.txt', 'stray\n');
    put(repos.slice, 'README.md', 'edited\n');
    const before = sh(repos.slice, 'rev-parse', 'HEAD');
    const { deps, gh } = makeDeps(repos);
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 1);
    assert.match(result.error.message, /junk\.txt/u);
    assert.match(result.error.message, /README\.md/u);
    assert.equal(sh(repos.slice, 'rev-parse', 'HEAD'), before);
    assert.equal(gh.calls.length, 0);
    assert.equal(repos.hasRemoteBranch(), false);
  } finally {
    repos.cleanup();
  }
});

test('refuses outside a slice branch and when there is nothing to land', async () => {
  const repos = makeRepos();
  try {
    const { deps } = makeDeps(repos);
    const nothing = await attempt(optsFor(repos), deps);
    assert.equal(nothing.code, 1);
    assert.match(nothing.error.message, /nothing to land/u);
    sh(repos.slice, 'checkout', '-q', 'main');
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const onMain = await attempt(optsFor(repos), deps);
    assert.equal(onMain.code, 1);
    assert.match(onMain.error.message, /slice worktree/u);
    assert.equal(repos.hasRemoteBranch(), false);
  } finally {
    repos.cleanup();
  }
});

test('re-running is idempotent: no new commit, no second PR, then a fix lands on the same PR', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const first = makeDeps(repos);
    assert.equal((await attempt(optsFor(repos), first.deps)).code, 0);
    const head = sh(repos.slice, 'rev-parse', 'HEAD');

    const again = makeDeps(repos, { gh: first.gh });
    const second = await attempt(optsFor(repos), again.deps);
    assert.equal(second.code, 0, second.error?.message);
    assert.equal(sh(repos.slice, 'rev-parse', 'HEAD'), head, 'no new commit');
    assert.equal(first.gh.created.length, 1, 'PR created once');
    assert.equal(
      again.calls.filter((c) => c.command === 'git' && c.args[0] === 'push').length,
      0,
      'identical remote is not pushed again',
    );
    assert.deepEqual(
      again.ledger,
      [['set', 'demo', '--state', 'PR_OPEN', '--pr', '7']],
      'an open PR keeps its state, no regression to LANDED_BRANCH',
    );

    put(repos.slice, 'src/feature.txt', 'feature fixed\n');
    const fixed = makeDeps(repos, { gh: first.gh });
    const third = await attempt(
      optsFor(repos, {
        messageFile: writeMessage(repos, goodMessage('fix(slice): repair the demo feature')),
      }),
      fixed.deps,
    );
    assert.equal(third.code, 0, third.error?.message);
    assert.equal(sh(repos.slice, 'rev-list', '--count', 'origin/main..HEAD'), '2');
    assert.equal(repos.remoteBranch(), sh(repos.slice, 'rev-parse', 'HEAD'));
    assert.equal(first.gh.created.length, 1, 'the open PR is reused');
    const push = fixed.calls.find((c) => c.command === 'git' && c.args[0] === 'push');
    assert.ok(
      push.args.some((a) => a.startsWith('--force-with-lease=refs/heads/slice/demo:')),
      'lease names the slice branch',
    );
    assert.ok(!push.args.some((a) => /(^|:)main$/u.test(a)), 'never pushes main');
  } finally {
    repos.cleanup();
  }
});

test('work committed by hand (rules/77) lands; the QA record is added alone, or warned about', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    commitAll(repos.slice, 'feat(slice): add the demo feature by hand');
    const noSummary = makeDeps(repos);
    const bare = parseArgs(['--paths', 'src/feature.txt']);
    assert.equal((await attempt(bare, noSummary.deps)).code, 0);
    assert.ok(noSummary.logs.some((l) => l.includes('no QA evidence record')));
    assert.equal(
      sh(repos.slice, 'rev-list', '--count', 'origin/main..HEAD'),
      '1',
      'nothing committed',
    );

    const withSummary = makeDeps(repos, { gh: noSummary.gh });
    const result = await attempt(optsFor(repos), withSummary.deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.deepEqual(sh(repos.slice, 'show', '--name-only', '--format=', 'HEAD').split('\n'), [
      'docs/qa-evidence/2026-12-12-demo.md',
    ]);
    assert.equal(repos.remoteBranch(), sh(repos.slice, 'rev-parse', 'HEAD'));
  } finally {
    repos.cleanup();
  }
});

test('an untracked QA record of the slice is part of the slice without being listed', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    put(
      repos.slice,
      'docs/qa-evidence/2026-12-11-demo.md',
      renderRecord({ slug: 'demo', summary: 'hand written record', date: '2026-12-11' }),
    );
    const { deps } = makeDeps(repos);
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.deepEqual(
      sh(repos.slice, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(),
      ['docs/qa-evidence/2026-12-11-demo.md', 'src/feature.txt'],
    );
  } finally {
    repos.cleanup();
  }
});

test('a push that dies after the hooks passed is accepted when origin already has the commit', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps, logs } = makeDeps(repos, {
      git: async (args, options, real) => {
        if (args[0] !== 'push') return null;
        await real('git', args, options);
        return { status: 141, stdout: '', stderr: 'client_loop: send disconnect' };
      },
    });
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.ok(logs.some((l) => l.includes('exited 141')));
  } finally {
    repos.cleanup();
  }
});

test('a push that really fails is an error', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps, gh } = makeDeps(repos, {
      git: async (args) =>
        args[0] === 'push' ? { status: 1, stdout: '', stderr: 'rejected (stale info)' } : null,
    });
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 1);
    assert.match(result.error.message, /git push failed/u);
    assert.equal(gh.created.length, 0);
  } finally {
    repos.cleanup();
  }
});

test('--watch after landing: green then merged exits 0 and records MERGED', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const gh = makeGh();
    gh.checks = [
      [{ name: 'Test', bucket: 'pending', link: '' }],
      [{ name: 'Test', bucket: 'pass', link: '' }],
    ];
    const { deps, ledger, logs, sleeps } = makeDeps(repos, { gh });
    let views = 0;
    const base = gh.handler.bind(gh);
    gh.handler = (args) => {
      if (args[0] === 'pr' && args[1] === 'view' && ++views >= 3) gh.prState = 'MERGED';
      return base(args);
    };
    const result = await attempt(optsFor(repos, { watch: true }), deps);
    assert.equal(result.code, 0, result.error?.message);
    assert.ok(sleeps.length >= 1 && sleeps.every((ms) => ms === 60_000));
    assert.ok(logs.some((l) => l.includes('checks green')));
    assert.deepEqual(ledger.at(-1), ['set', 'demo', '--state', 'MERGED', '--pr', '7']);
  } finally {
    repos.cleanup();
  }
});

test('--watch on a clean, landed slice watches the open PR without committing', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const landed = makeDeps(repos);
    assert.equal((await attempt(optsFor(repos), landed.deps)).code, 0);
    landed.gh.prState = 'MERGED';
    const again = makeDeps(repos, { gh: landed.gh });
    const opts = parseArgs(['--paths', 'src/feature.txt', '--watch']);
    const result = await attempt(opts, again.deps);
    assert.equal(result.code, 0, result.error?.message);
  } finally {
    repos.cleanup();
  }
});

// ---- watchPr, on a fake clock -------------------------------------------------------------

function watchHarness(gh) {
  let clock = 0;
  const sleeps = [];
  const logs = [];
  return {
    sleeps,
    logs,
    run: (cmd, args) => Promise.resolve(gh.handler(args)),
    log: (m) => logs.push(m),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
  };
}

test('watch red: exits 3 on the first failing check and prints scrubbed log lines', async () => {
  const gh = makeGh();
  gh.checks = [
    [{ name: 'Static (chat)', bucket: 'pending', link: '' }],
    [
      {
        name: 'Static (chat)',
        bucket: 'fail',
        link: 'https://github.com/acme/claw/actions/runs/555/job/9',
      },
      { name: 'Test (chat)', bucket: 'pending', link: '' },
    ],
  ];
  gh.logs = `step\terror TS2322 near ${FAKE_PAT}\nstep\t${FAKE_BEARER}\nthird`;
  const h = watchHarness(gh);
  const result = await watchPr({ ...h, cwd: '.', env: {}, number: 7 });
  assert.equal(result.code, 3);
  assert.deepEqual(result.failed, ['Static (chat)']);
  const printed = h.logs.join('\n');
  assert.match(printed, /Static \(chat\)/u);
  assert.match(printed, /TS2322/u);
  assert.ok(!printed.includes(FAKE_PAT), 'token scrubbed from the failing log');
  assert.ok(!printed.includes(FAKE_BEARER), 'bearer scrubbed from the failing log');
  assert.equal(h.sleeps.length, 1);
  assert.ok(gh.calls.some((c) => c[0] === 'run' && c[2] === '555' && c[3] === '--log-failed'));
});

test('watch green: waits for the merge, then exits 0', async () => {
  const gh = makeGh();
  gh.checks = [[{ name: 'Test', bucket: 'pending' }], [{ name: 'Test', bucket: 'pass' }]];
  let views = 0;
  const base = gh.handler.bind(gh);
  gh.handler = (args) => {
    if (args[0] === 'pr' && args[1] === 'view' && ++views === 4) gh.prState = 'MERGED';
    return base(args);
  };
  const h = watchHarness(gh);
  const result = await watchPr({ ...h, cwd: '.', env: {}, number: 7 });
  assert.equal(result.code, 0);
  assert.equal(h.sleeps.length, 3);
  assert.equal(
    h.logs.filter((l) => l.includes('checks green')).length,
    1,
    'green is announced once',
  );
});

test('watch timeout: a hard 40-minute cap, one poll per minute, exit 4', async () => {
  const gh = makeGh();
  gh.checks = [[{ name: 'Test', bucket: 'pending' }]];
  const h = watchHarness(gh);
  const result = await watchPr({ ...h, cwd: '.', env: {}, number: 7 });
  assert.equal(result.code, 4);
  assert.equal(h.sleeps.length, 40);
  assert.ok(h.sleeps.every((ms) => ms === 60_000));
  assert.equal(gh.calls.filter((c) => c[1] === 'checks').length, 41);
});

test('watch with no checks reported yet keeps waiting; a closed PR exits 5', async () => {
  const gh = makeGh();
  gh.checks = [[], [{ name: 'Test', bucket: 'pass' }]];
  const h = watchHarness(gh);
  const base = gh.handler.bind(gh);
  let views = 0;
  gh.handler = (args) => {
    if (args[0] === 'pr' && args[1] === 'view' && ++views === 3) gh.prState = 'CLOSED';
    return base(args);
  };
  const result = await watchPr({ ...h, cwd: '.', env: {}, number: 7 });
  assert.equal(result.code, 5);
  assert.equal(h.sleeps.length, 2);
});

test('watch arms its wording from the auto-merge switch', async () => {
  const gh = makeGh();
  gh.checks = [[{ name: 'Test', bucket: 'pass' }]];
  gh.prState = 'MERGED';
  const off = watchHarness(gh);
  await watchPr({ ...off, cwd: '.', env: {}, number: 7 });
  gh.prState = 'OPEN';
  gh.checks = [[{ name: 'Test', bucket: 'pass' }]];
  let views = 0;
  const base = gh.handler.bind(gh);
  gh.handler = (args) => {
    if (args[0] === 'pr' && args[1] === 'view' && ++views === 2) gh.prState = 'MERGED';
    return base(args);
  };
  const h = watchHarness(gh);
  await watchPr({ ...h, cwd: '.', env: {}, number: 7 });
  assert.ok(h.logs.some((l) => l.includes('auto-merge is off: ask the lead')));
});

// ---- scrubbing ----------------------------------------------------------------------------

test('scrub removes tokens, bearer headers, credentialed URLs and env token values', () => {
  const secret = 'literal-env-secret-value';
  const text = [
    `token ${FAKE_PAT}`,
    `Authorization: ${FAKE_BEARER}`,
    `url https://user:hunter2pass@github.com/acme/claw.git`,
    `env ${secret}`,
    `fine github_pat_${'Z9y8X7w6'.repeat(4)}`,
    'harmless text stays',
  ].join('\n');
  const out = scrub(text, { GH_TOKEN: secret });
  for (const leaked of [FAKE_PAT, 'abcDEF123456', 'hunter2pass', secret, 'Z9y8X7w6']) {
    assert.ok(!out.includes(leaked), `${leaked} removed`);
  }
  assert.match(out, /harmless text stays/u);
  assert.match(out, /https:\/\/\[redacted\]@github\.com/u);
});

test('scrub also covers runner failures surfaced as errors', async () => {
  const repos = makeRepos();
  try {
    put(repos.slice, 'src/feature.txt', 'feature\n');
    const { deps } = makeDeps(repos, {
      git: async (args) =>
        args[0] === 'fetch'
          ? {
              status: 128,
              stdout: '',
              stderr: `fatal: could not read from https://x-access-token:${FAKE_PAT}@github.com/acme/claw`,
            }
          : null,
    });
    const result = await attempt(optsFor(repos), deps);
    assert.equal(result.code, 1);
    assert.ok(!result.error.message.includes(FAKE_PAT), 'git error text is scrubbed');
  } finally {
    repos.cleanup();
  }
});

// ---- pure units ---------------------------------------------------------------------------

test('classifyConflict routes the generated, mixed, union, lockfile and other files', () => {
  const expected = {
    '.ai/manifests/services.json': 'generated',
    '.ai/BOOTSTRAP.md': 'generated',
    'docs/features/ai-native-engineering-os/inventory.snapshot.json': 'generated',
    'apps/claw-chat-service/AGENTS.md': 'generated',
    'CODEX.md': 'generated',
    'AGENTS.md': 'mixed',
    'wiki/Deployment.md': 'mixed',
    'context/testing-map.md': 'mixed',
    'context/workspace-map.md': 'mixed',
    'docs/15-ai-context/ai-context-pack.md': 'mixed',
    'apps/claw-frontend/src/lib/i18n/locales/de.ts': 'union',
    'docs/13-adr/adr-index.md': 'union',
    'package-lock.json': 'lockfile',
    'apps/claw-chat-service/src/app.ts': 'other',
    '.ai/local/current-context.md': 'other',
  };
  for (const [file, kind] of Object.entries(expected))
    assert.equal(classifyConflict(file), kind, file);
});

test('unionHunk keeps both sides, de-duplicates significant lines and keeps structure', () => {
  const merged = unionHunk(['  b: 2,', '  d: 4,', '},'], ['  c: 3,', '  d: 4,', '},']).lines;
  assert.deepEqual(merged, ['  b: 2,', '  d: 4,', '},', '  c: 3,', '},']);
  assert.deepEqual(unionHunk(['same'], ['same']).lines, ['same']);
});

test('resolveUnion handles diff3 markers and CRLF files', () => {
  const conflicted = [
    'a',
    '<<<<<<< HEAD',
    'ours',
    '||||||| base',
    'old',
    '=======',
    'theirs',
    '>>>>>>> slice',
    'z',
    '',
  ].join('\r\n');
  const result = resolveUnion(conflicted, 'apps/x/locales/en.ts');
  assert.equal(result.text, ['a', 'ours', 'theirs', 'z', ''].join('\r\n'));
  assert.ok(resolveUnion('<<<<<<< HEAD\nours\n', 'x').unresolved);
});

test('resolveCountOnly settles fragment-only differences and refuses prose', () => {
  const frag = (n) => `Total <!-- count:specFiles -->${String(n)}<!-- /count -->`;
  const same = `<<<<<<< HEAD\n${frag(1)}\n=======\n${frag(2)}\n>>>>>>> slice\n`;
  assert.equal(resolveCountOnly(same).text, `${frag(1)}\n`);
  const prose = `<<<<<<< HEAD\n${frag(1)}\nmain\n=======\n${frag(2)}\nslice\n>>>>>>> slice\n`;
  assert.ok(resolveCountOnly(prose).unresolved);
});

test('validateMessage accepts a good message, CRLF included, and builds the PR body', () => {
  const good = validateMessage(goodMessage().replace(/\n/gu, '\r\n'));
  assert.deepEqual(good.problems, []);
  assert.equal(good.header, 'feat(slice): add the demo feature');
  const body = buildPrBody(good.body);
  assert.ok(body.endsWith(`${PR_FOOTER}\n`));
  assert.ok(!body.includes(CO_AUTHOR));
  assert.ok(validateMessage('Feat: Bad.\n').problems.length >= 3);
});

test('arguments: explicit paths only, CRLF path files, usage text', () => {
  assert.throws(() => normalizePath('.'), /explicit/u);
  assert.throws(() => normalizePath('../x'), /\.\./u);
  assert.throws(() => normalizePath('src/*.ts'), /pattern/u);
  assert.throws(() => normalizePath('/etc/passwd'), /repo-relative/u);
  assert.throws(() => normalizePath('C:/x'), /repo-relative/u);
  assert.equal(normalizePath('.\\src\\a.ts'), 'src/a.ts');
  const list = readPathList(
    parseArgs(['--paths-file', 'p.txt']),
    () => '# slice\r\nsrc/a.ts\r\n\r\nsrc/dir/\r\nsrc/a.ts\r\n',
  );
  assert.deepEqual(list, ['src/a.ts', 'src/dir']);
  assert.ok(
    isListed('src/dir/x.ts', list) &&
      isListed('src/a.ts', list) &&
      !isListed('src/dirx/y.ts', list),
  );
  assert.throws(() => readPathList(parseArgs([])), /--paths/u);
  assert.throws(() => parseArgs(['--paths', 'a', '--paths-file', 'b']), /not both/u);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/u);
  assert.deepEqual(splitCommand('node "tools/a b.mjs" --x'), ['node', 'tools/a b.mjs', '--x']);
  assert.match(USAGE, /slice:land/u);
});

test('the QA record: NOT_RUN lanes name the change, the checker accepts it, DONE only when closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slice-land-qa-'));
  try {
    const refused = ensureRecord({ cwd: dir, slug: 'demo', summary: '', today: '2026-12-12' });
    assert.match(refused.problems[0], /--summary/u);

    const made = ensureRecord({
      cwd: dir,
      slug: 'demo',
      summary: 'the land tooling under tools/slice',
      today: '2026-12-12',
    });
    assert.equal(made.created, true);
    assert.deepEqual(made.problems, []);
    const text = read(dir, made.rel);
    assert.equal(
      (text.match(/\| NOT_RUN \| slice changed the land tooling under tools\/slice/gu) ?? [])
        .length,
      15,
    );

    const again = ensureRecord({ cwd: dir, slug: 'demo', summary: 'ignored', today: '2027-01-01' });
    assert.equal(again.created, false);
    assert.equal(again.rel, made.rel, 'an existing record is reused, never overwritten');

    const lanes = Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [
        `L${String(i + 1).padStart(2, '0')}`,
        { status: 'NOT_APPLICABLE', detail: 'the slice only changes repository tooling' },
      ]),
    );
    lanes.L01 = {
      status: 'PASS',
      detail: 'node --test tools/__tests__/slice-land.test.mjs: all passed',
    };
    const done = renderRecord({ slug: 'x', summary: 'tooling only', lanes, date: '2026-12-12' });
    assert.match(done, /^Verdict: DONE$/mu);
    assert.deepEqual(validateRecord(done), []);
    assert.throws(
      () =>
        renderRecord({
          slug: 'x',
          summary: 'tooling only',
          lanes: { L01: { status: 'MAYBE', detail: 'x' } },
          date: 'd',
        }),
      /not one of/u,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
