import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { pullMain } from '../slice/pull-main.mjs';
import { createSandbox } from '../slice/lib/test-repo.mjs';

const CLI = fileURLToPath(new URL('../slice/pull-main.mjs', import.meta.url));

/** A sandbox plus a second clone that stands for "someone else pushed to origin". */
function setup(files = {}) {
  const box = createSandbox();
  if (Object.keys(files).length > 0) {
    box.commit(files, 'seed');
    box.git(['push', 'origin', 'main']);
  }
  const other = join(box.root, 'other');
  box.git(['clone', '-q', '-c', 'core.autocrlf=false', box.origin, other], box.root);
  for (const [key, value] of [
    ['user.name', 'Other'],
    ['user.email', 'other@example.invalid'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false'],
  ]) {
    box.git(['config', key, value], other);
  }
  return {
    ...box,
    other,
    /** Commit `changes` (null deletes) in the other clone and push it. */
    publish(changes) {
      for (const [path, content] of Object.entries(changes)) {
        if (content === null) rmSync(join(other, path));
        else box.write({ [path]: content }, other);
      }
      box.git(['add', '-A'], other);
      box.git(['commit', '-qm', 'from other'], other);
      box.git(['push', '-q', 'origin', 'main'], other);
      return box.git(['rev-parse', 'HEAD'], other);
    },
    /** `env` adds variables, as a git hook does. */
    pull(env = {}) {
      return spawnSync(process.execPath, [CLI, '--repo', box.repo], {
        encoding: 'utf8',
        env: { ...process.env, ...env },
        windowsHide: true,
      });
    },
    read: (path) => readFileSync(join(box.repo, path), 'utf8'),
    head: () => box.git(['rev-parse', 'HEAD']),
    status: () => box.git(['status', '--porcelain']),
    stashes: () => box.git(['stash', 'list']),
  };
}

const LINES = 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n';

/** Everything a refusal must leave exactly as it was. */
function snapshot(box, paths) {
  return {
    head: box.head(),
    status: box.status(),
    files: paths.map((path) => (existsSync(join(box.repo, path)) ? box.read(path) : null)),
  };
}

function withBox(files, run) {
  const box = setup(files);
  try {
    run(box);
  } finally {
    box.cleanup();
  }
}

test('moves a clean main forward, with added and deleted files', () => {
  withBox({ 'gone.txt': 'x\n' }, (box) => {
    const tip = box.publish({ 'gone.txt': null, 'new/file.txt': 'hello\n' });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.head(), tip);
    assert.equal(box.read('new/file.txt'), 'hello\n');
    assert.equal(existsSync(join(box.repo, 'gone.txt')), false);
    assert.equal(box.status(), '');
  });
});

test('says so when there is nothing to pull, and keeps unsaved work', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.write({ 'a.txt': `${LINES}mine\n` });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /up to date/);
    assert.equal(box.read('a.txt'), `${LINES}mine\n`);
  });
});

test('keeps unsaved, staged and untracked work in files the incoming commits did not touch', () => {
  withBox({ 'a.txt': LINES, 'b.txt': LINES }, (box) => {
    box.publish({ 'c.txt': 'theirs\n' });
    box.write({ 'a.txt': `${LINES}unsaved\n`, 'b.txt': `${LINES}staged\n`, 'u.txt': 'u\n' });
    box.git(['add', 'b.txt']);
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.read('a.txt'), `${LINES}unsaved\n`);
    assert.equal(box.read('b.txt'), `${LINES}staged\n`);
    assert.equal(box.read('c.txt'), 'theirs\n');
    assert.deepEqual(box.git(['diff', '--cached', '--name-only']).split('\n'), ['b.txt']);
    assert.equal(box.stashes(), '');
  });
});

test('merges a file changed on both sides and keeps every unsaved line', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    const tip = box.publish({ 'a.txt': LINES.replace('one', 'ONE from origin') });
    box.write({ 'a.txt': LINES.replace('seven', 'SEVEN unsaved') });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.head(), tip);
    assert.equal(
      box.read('a.txt'),
      LINES.replace('one', 'ONE from origin').replace('seven', 'SEVEN unsaved'),
    );
    assert.equal(box.git(['diff', '--cached', '--name-only']), '');
    assert.match(box.status(), /M a\.txt/);
  });
});

test('merges a CRLF working file and writes it back as CRLF', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.publish({ 'a.txt': LINES.replace('one', 'ONE from origin') });
    const unsaved = LINES.replace('seven', 'SEVEN unsaved').replaceAll('\n', '\r\n');
    box.write({ 'a.txt': unsaved });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.read('a.txt'), unsaved.replace('one', 'ONE from origin'));
  });
});

test('refuses a clash on the same line and changes nothing at all', () => {
  withBox({ 'a.txt': LINES, 'b.txt': LINES }, (box) => {
    box.publish({ 'a.txt': LINES.replace('two', 'origin'), 'b.txt': 'rewritten\n' });
    box.write({ 'a.txt': LINES.replace('two', 'mine') });
    const before = snapshot(box, ['a.txt', 'b.txt']);
    const result = box.pull();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /a\.txt/);
    assert.deepEqual(snapshot(box, ['a.txt', 'b.txt']), before);
  });
});

test('refuses when origin deleted a file with unsaved changes', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.publish({ 'a.txt': null });
    box.write({ 'a.txt': `${LINES}mine\n` });
    const before = snapshot(box, ['a.txt']);
    assert.equal(box.pull().status, 1);
    assert.deepEqual(snapshot(box, ['a.txt']), before);
  });
});

test('refuses to overwrite a different untracked file, accepts an identical one', () => {
  withBox({}, (box) => {
    const tip = box.publish({ 'n.txt': 'theirs\n' });
    box.write({ 'n.txt': 'mine\n' });
    assert.equal(box.pull().status, 1);
    assert.equal(box.read('n.txt'), 'mine\n');
    box.write({ 'n.txt': 'theirs\n' });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.head(), tip);
    assert.equal(box.status(), '');
  });
});

test('refuses to replace a local folder with an incoming file', () => {
  withBox({}, (box) => {
    box.publish({ thing: 'a file\n' });
    box.write({ 'thing/keep.txt': 'mine\n' });
    assert.equal(box.pull().status, 1);
    assert.equal(box.read('thing/keep.txt'), 'mine\n');
  });
});

test('refuses while somebody holds index.lock and leaves the lock alone', () => {
  withBox({}, (box) => {
    box.publish({ 'n.txt': 'theirs\n' });
    const lock = join(box.repo, '.git', 'index.lock');
    writeFileSync(lock, '');
    const before = box.head();
    const result = box.pull();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /index\.lock/);
    assert.equal(box.head(), before);
    assert.equal(existsSync(lock), true);
  });
});

test('refuses local commits that diverged, and any branch but main', () => {
  withBox({}, (box) => {
    box.publish({ 'n.txt': 'theirs\n' });
    const local = box.commit({ 'm.txt': 'mine\n' }, 'local');
    assert.equal(box.pull().status, 1);
    assert.equal(box.head(), local);
    box.git(['switch', '-q', '-c', 'side']);
    const result = box.pull();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /main/);
  });
});

test('moves a submodule pointer without touching its folder', () => {
  withBox({}, (box) => {
    const pointer = box.head();
    mkdirSync(join(box.other, 'sub'));
    box.git(['update-index', '--add', '--cacheinfo', `160000,${pointer},sub`], box.other);
    box.git(['commit', '-qm', 'add pointer'], box.other);
    box.git(['push', '-q', 'origin', 'main'], box.other);
    box.write({ 'sub/inside.txt': 'mine\n' });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.read('sub/inside.txt'), 'mine\n');
    assert.match(box.git(['ls-files', '-s', 'sub']), new RegExp(`^160000 ${pointer}`));
  });
});

test('keeps an edit that git was told not to look at (assume-unchanged, skip-worktree)', () => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    withBox({ 'a.txt': LINES }, (box) => {
      box.publish({ 'a.txt': LINES.replace('two', 'origin') });
      box.git(['update-index', flag, 'a.txt']);
      box.write({ 'a.txt': LINES.replace('two', 'mine') });
      const before = box.head();
      assert.equal(box.pull().status, 1, flag);
      assert.equal(box.read('a.txt'), LINES.replace('two', 'mine'), flag);
      assert.equal(box.head(), before, flag);
    });
  }
});

test('another program writes, adds, removes or stages a file in the middle: nothing changes', () => {
  const incoming = { 'a.txt': LINES.replace('two', 'origin'), 'gone.txt': null, 'new.txt': 'n\n' };
  const during = {
    'an edit of a file about to be replaced': (box) => box.write({ 'a.txt': 'saved just now\n' }),
    'an edit of a file about to be deleted': (box) => box.write({ 'gone.txt': 'saved just now\n' }),
    'a new file where one is about to be written': (box) => box.write({ 'new.txt': 'mine\n' }),
    'a git add': (box) => {
      box.write({ 'a.txt': 'staged just now\n' });
      box.git(['add', 'a.txt']);
    },
    'a git command that holds the lock': (box) =>
      writeFileSync(join(box.repo, '.git', 'index.lock'), ''),
  };
  for (const [name, act] of Object.entries(during)) {
    withBox({ 'a.txt': LINES, 'gone.txt': 'x\n' }, (box) => {
      box.publish(incoming);
      const paths = ['a.txt', 'gone.txt', 'new.txt'];
      let before;
      const onPlanned = () => {
        act(box);
        before = snapshot(box, paths);
      };
      assert.throws(() => pullMain(box.repo, { onPlanned }), /run it again|index\.lock/u, name);
      assert.deepEqual(snapshot(box, paths), before, name);
    });
  }
});

test('a binary file is never changed as if it were text', () => {
  withBox({ 'a.bin': '\0one\r\ntwo' }, (box) => {
    box.publish({ 'a.bin': '\0one\r\nthree' });
    box.write({ 'a.bin': '\0one\ntwo' });
    assert.equal(box.pull().status, 1);
    assert.equal(box.read('a.bin'), '\0one\ntwo');
  });
});

test('mixed line ends stay exactly as they were', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.publish({ 'a.txt': LINES.replace('seven', 'SEVEN from origin') });
    const unsaved = LINES.replace('one\n', 'one\r\n');
    box.write({ 'a.txt': unsaved });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.read('a.txt'), unsaved.replace('seven', 'SEVEN from origin'));
  });
});

test('works with core.autocrlf=true: a clean file stays clean, an edited one keeps its edit', () => {
  withBox({ 'a.txt': LINES, 'b.txt': LINES }, (box) => {
    box.git(['config', 'core.autocrlf', 'true']);
    for (const path of ['a.txt', 'b.txt']) rmSync(join(box.repo, path));
    box.git(['checkout-index', '-a', '-f']);
    assert.equal(box.read('a.txt'), LINES.replaceAll('\n', '\r\n'));
    const changed = LINES.replace('one', 'ONE from origin');
    box.publish({ 'a.txt': changed, 'b.txt': changed });
    box.write({ 'b.txt': LINES.replace('seven', 'mine').replaceAll('\n', '\r\n') });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.read('a.txt'), changed.replaceAll('\n', '\r\n'));
    assert.equal(box.read('b.txt'), changed.replace('seven', 'mine').replaceAll('\n', '\r\n'));
    assert.match(box.status(), /^M b\.txt$/u);
  });
});

test('keeps a copy of every unsaved file it merges', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.publish({ 'a.txt': LINES.replace('one', 'ONE from origin') });
    const unsaved = LINES.replace('seven', 'SEVEN unsaved');
    box.write({ 'a.txt': unsaved });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    const kept = join(box.repo, '.git', 'main-pull');
    const [run] = readdirSync(kept);
    assert.equal(readFileSync(join(kept, run, 'unsaved', 'a.txt'), 'utf8'), unsaved);
    assert.match(result.stdout, /main-pull/u);
  });
});

test('refuses when origin renamed a file with unsaved changes', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    box.publish({ 'a.txt': null, 'b.txt': LINES });
    box.write({ 'a.txt': `${LINES}mine\n` });
    const before = snapshot(box, ['a.txt', 'b.txt']);
    assert.equal(box.pull().status, 1);
    assert.deepEqual(snapshot(box, ['a.txt', 'b.txt']), before);
  });
});

test('takes a rename that only changes letter case', () => {
  withBox({ 'Read.txt': LINES }, (box) => {
    box.git(['mv', 'Read.txt', 'read.txt'], box.other);
    box.publish({});
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(readdirSync(box.repo).includes('read.txt'));
    assert.equal(box.read('read.txt'), LINES);
    assert.equal(box.status(), '');
  });
});

test('refuses to overwrite an ignored file', () => {
  withBox({ '.gitignore': 'local.txt\n' }, (box) => {
    box.write({ 'local.txt': 'mine\n' });
    box.write({ 'local.txt': 'theirs\n' }, box.other);
    box.git(['add', '-f', 'local.txt'], box.other);
    box.publish({});
    assert.equal(box.pull().status, 1);
    assert.equal(box.read('local.txt'), 'mine\n');
  });
});

test('a git hook that exports GIT_DIR cannot point it at another repository', () => {
  withBox({}, (box) => {
    const tip = box.publish({ 'n.txt': 'theirs\n' });
    const result = box.pull({ GIT_DIR: join(box.other, '.git'), GIT_WORK_TREE: box.other });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.head(), tip);
  });
});

test('keeps a file that already holds the incoming text plus newer lines', () => {
  withBox({ 'a.txt': LINES }, (box) => {
    const landed = LINES.replace('two\n', 'TWO\nadded\n');
    const tip = box.publish({ 'a.txt': landed, 'n.txt': 'one\ntwo\n' });
    const newer = landed.replace('added\n', 'added\nnewer\n');
    box.write({ 'a.txt': newer.replaceAll('\n', '\r\n'), 'n.txt': 'one\ntwo\nnewer\n' });
    const result = box.pull();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(box.head(), tip);
    assert.equal(box.read('a.txt'), newer.replaceAll('\n', '\r\n'));
    assert.equal(box.read('n.txt'), 'one\ntwo\nnewer\n');
    assert.match(result.stdout, /kept a\.txt/u);
    assert.equal(box.git(['diff', '--cached', '--name-only']), '');
  });
});

test('refuses when that file would bring back a line origin removed, or misses an incoming one', () => {
  const landed = LINES.replace('two\nthree\n', 'TWO\n');
  for (const unsaved of [
    LINES.replace('two\n', 'TWO\n'), // still has "three", which origin removed
    landed.replace('TWO\n', 'TWO, edited\n'),
  ]) {
    withBox({ 'a.txt': LINES }, (box) => {
      box.publish({ 'a.txt': landed });
      box.write({ 'a.txt': unsaved });
      const before = snapshot(box, ['a.txt']);
      const result = box.pull();
      assert.equal(result.status, 1, result.stdout);
      assert.deepEqual(snapshot(box, ['a.txt']), before);
    });
  }
});
