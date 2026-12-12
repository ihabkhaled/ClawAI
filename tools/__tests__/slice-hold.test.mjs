import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { cleanReason, HOLD_VARIABLE, holdFile, main as holdMain } from '../slice/hold.mjs';

const HOLD_CLI = fileURLToPath(new URL('../slice/hold.mjs', import.meta.url));

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'claw-slice-hold-test-'));
  return {
    dir,
    file: join(dir, 'deploy-hold.json'),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** A fake `gh`: records every call, answers from `script`. */
function fakeGh(script = {}) {
  const calls = [];
  const runner = (args, options = {}) => {
    calls.push({ args, input: options.input });
    const key = args.slice(0, 2).join(' ');
    const reply = script[key] ?? { status: 0, stdout: '', stderr: '' };
    return { error: null, ...reply };
  };
  return { runner, calls };
}

const missingGh = () => ({
  status: null,
  stdout: '',
  stderr: '',
  error: Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }),
});

async function run(argv, deps) {
  let out = '';
  let err = '';
  const code = await holdMain(argv, { out: (t) => (out += t), err: (t) => (err += t), deps });
  return { code, out, err };
}

test('on with gh: writes the local file and sets the repository variable from stdin', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh();
    const result = await run(
      ['on', '--wave', 'wave-12', '--reason', 'five slices landing', '--slices', '5'],
      {
        file,
        runner: gh.runner,
        now: () => Date.UTC(2026, 11, 12),
      },
    );
    assert.equal(result.code, 0, result.err);
    const local = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(local, {
      wave: 'wave-12',
      reason: 'five slices landing',
      slices: 5,
      since: '2026-12-12T00:00:00.000Z',
    });
    assert.equal(gh.calls.length, 1);
    assert.deepEqual(gh.calls[0].args, ['variable', 'set', HOLD_VARIABLE]);
    assert.deepEqual(
      JSON.parse(gh.calls[0].input),
      local,
      'the value travels on stdin, not in argv',
    );
    assert.match(result.out, /remote variable CLAW_DEPLOY_HOLD: set/);
  } finally {
    cleanup();
  }
});

test('on without gh: only the local file is written and the output says the remote flag was NOT set', async () => {
  const { file, cleanup } = scratch();
  try {
    const result = await run(['on', '--wave', 'w', '--reason', 'r'], { file, runner: missingGh });
    assert.equal(result.code, 5);
    assert.equal(existsSync(file), true);
    assert.match(result.out, /NOT set/);
    assert.match(result.out, /gh is not installed/);
    assert.match(result.err, /remote flag was NOT set/);
  } finally {
    cleanup();
  }
});

test("on when gh runs but fails (not signed in): partial, with gh's own message", async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh({
      'variable set': {
        status: 4,
        stdout: '',
        stderr: 'To get started with GitHub CLI, please run: gh auth login\n',
      },
    });
    const result = await run(['on', '--wave', 'w', '--reason', 'r'], { file, runner: gh.runner });
    assert.equal(result.code, 5);
    assert.match(result.out, /gh auth login/);
    assert.equal(existsSync(file), true);
  } finally {
    cleanup();
  }
});

test('on --local-only never calls gh and succeeds', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh();
    const result = await run(['on', '--wave', 'w', '--reason', 'r', '--local-only'], {
      file,
      runner: gh.runner,
    });
    assert.equal(result.code, 0);
    assert.equal(gh.calls.length, 0);
    assert.match(result.out, /skipped/);
  } finally {
    cleanup();
  }
});

test('off removes the file and deletes the variable; an already-absent variable is fine', async () => {
  const { file, cleanup } = scratch();
  try {
    writeFileSync(file, JSON.stringify({ wave: 'w', reason: 'r', since: 'x' }));
    const gh = fakeGh();
    const result = await run(['off'], { file, runner: gh.runner });
    assert.equal(result.code, 0);
    assert.equal(existsSync(file), false);
    assert.deepEqual(gh.calls[0].args, ['variable', 'delete', HOLD_VARIABLE]);

    const absent = fakeGh({
      'variable delete': {
        status: 1,
        stdout: '',
        stderr: 'could not find variable CLAW_DEPLOY_HOLD (HTTP 404)',
      },
    });
    const again = await run(['off'], { file, runner: absent.runner });
    assert.equal(again.code, 0, again.err);
    assert.match(again.out, /already absent/);
  } finally {
    cleanup();
  }
});

test('off without gh removes the local file, says the remote flag was NOT cleared, exit 5', async () => {
  const { file, cleanup } = scratch();
  try {
    writeFileSync(file, JSON.stringify({ wave: 'w', reason: 'r', since: 'x' }));
    const result = await run(['off'], { file, runner: missingGh });
    assert.equal(result.code, 5);
    assert.equal(existsSync(file), false);
    assert.match(result.out, /NOT cleared/);
  } finally {
    cleanup();
  }
});

test('a second wave cannot take over a hold without --force; the same wave can refresh it', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh();
    assert.equal(
      (await run(['on', '--wave', 'a', '--reason', 'one'], { file, runner: gh.runner })).code,
      0,
    );
    const refused = await run(['on', '--wave', 'b', '--reason', 'two'], {
      file,
      runner: gh.runner,
    });
    assert.equal(refused.code, 3);
    assert.match(refused.err, /wave "a" already holds deploys/);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).wave, 'a');
    assert.equal(gh.calls.length, 1, 'a refused hold never reaches gh');
    assert.equal(
      (await run(['on', '--wave', 'a', '--reason', 'refreshed'], { file, runner: gh.runner })).code,
      0,
    );
    assert.equal(
      (await run(['on', '--wave', 'b', '--reason', 'two', '--force'], { file, runner: gh.runner }))
        .code,
      0,
    );
    const wrongOff = await run(['off', '--wave', 'a'], { file, runner: gh.runner });
    assert.equal(wrongOff.code, 3);
    assert.equal((await run(['off', '--wave', 'b'], { file, runner: gh.runner })).code, 0);
  } finally {
    cleanup();
  }
});

test('status shows the local file and the remote variable, and flags a mismatch', async () => {
  const { file, cleanup } = scratch();
  try {
    const value = JSON.stringify({ wave: 'w', reason: 'r', since: 's' });
    const on = fakeGh({ 'variable get': { status: 0, stdout: `${value}\n`, stderr: '' } });
    writeFileSync(file, value);
    const both = await run(['status'], { file, runner: on.runner });
    assert.equal(both.code, 0);
    assert.match(both.out, /local file .*: ON wave w/);
    assert.match(both.out, /remote variable CLAW_DEPLOY_HOLD: ON wave w \(r\)/);
    assert.doesNotMatch(both.out, /MISMATCH/);

    const off = fakeGh({
      'variable get': { status: 1, stdout: '', stderr: 'variable CLAW_DEPLOY_HOLD not found' },
    });
    const mismatch = await run(['status'], { file, runner: off.runner });
    assert.match(mismatch.out, /remote variable CLAW_DEPLOY_HOLD: off/);
    assert.match(mismatch.out, /MISMATCH/);

    const json = JSON.parse((await run(['status', '--json'], { file, runner: off.runner })).out);
    assert.equal(json.consistent, false);
    assert.equal(json.remote.state, 'absent');

    const noGh = await run(['status'], { file, runner: missingGh });
    assert.match(noGh.out, /unknown \(gh is not installed/);
    assert.doesNotMatch(noGh.out, /MISMATCH/, 'an unknown remote is not a mismatch');
  } finally {
    cleanup();
  }
});

test('status with nothing set reports off in both places', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh({ 'variable get': { status: 1, stdout: '', stderr: 'HTTP 404: Not Found' } });
    const result = await run(['status'], { file, runner: gh.runner });
    assert.match(result.out, /: off\n/);
    assert.match(result.out, /off \(variable not set\)/);
  } finally {
    cleanup();
  }
});

test('--repo is passed to gh only in owner/name form', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh();
    assert.equal(
      (
        await run(['on', '--wave', 'w', '--reason', 'r', '--repo', 'acme/clawai'], {
          file,
          runner: gh.runner,
        })
      ).code,
      0,
    );
    assert.deepEqual(gh.calls[0].args, ['variable', 'set', HOLD_VARIABLE, '-R', 'acme/clawai']);
    const bad = await run(['on', '--wave', 'w', '--reason', 'r', '--repo', 'acme/x; rm -rf'], {
      file,
      runner: gh.runner,
    });
    assert.equal(bad.code, 1);
    assert.equal(gh.calls.length, 1);
  } finally {
    cleanup();
  }
});

test('input validation and reason hygiene', async () => {
  const { file, cleanup } = scratch();
  try {
    const gh = fakeGh();
    for (const argv of [
      ['on'],
      ['on', '--wave', 'w'],
      ['on', '--reason', 'r'],
      ['on', '--wave', '../x', '--reason', 'r'],
      ['on', '--wave', 'w', '--reason', 'r', '--slices', 'many'],
      ['on', '--wave', 'w', '--reason', 'r', 'stray'],
      ['bogus'],
    ]) {
      const result = await run(argv, { file, runner: gh.runner });
      assert.equal(result.code, 1, argv.join(' '));
    }
    assert.equal(existsSync(file), false);
    assert.equal(gh.calls.length, 0);
    assert.equal(cleanReason('line one\nline two\u0007\t  end'), 'line one line two end');
    assert.equal(cleanReason('x'.repeat(500)).length, 200);
    const flagLike = await run(['on', '--wave', 'w', '--reason', 'no --force here'], {
      file,
      runner: gh.runner,
    });
    assert.equal(flagLike.code, 0);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).reason, 'no --force here');
  } finally {
    cleanup();
  }
});

test('the local file lives under .ai/local (gitignored) unless CLAW_HOLD_FILE says otherwise', () => {
  assert.match(holdFile({}).replace(/\\/g, '/'), /\.ai\/local\/deploy-hold\.json$/);
  assert.equal(holdFile({ CLAW_HOLD_FILE: '/x/y.json' }), '/x/y.json');
});

test('a corrupt local file does not crash status and is replaced by on', async () => {
  const { file, cleanup } = scratch();
  try {
    writeFileSync(file, '{not json');
    const gh = fakeGh({ 'variable get': { status: 1, stdout: '', stderr: 'not found' } });
    assert.match(
      (await run(['status'], { file, runner: gh.runner })).out,
      /present but unreadable/,
    );
    assert.equal(
      (await run(['on', '--wave', 'w', '--reason', 'r'], { file, runner: gh.runner })).code,
      0,
    );
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).wave, 'w');
  } finally {
    cleanup();
  }
});

test('CLI end to end: with gh unavailable the process exits 5 and the file is written', () => {
  const { dir, file, cleanup } = scratch();
  try {
    // an empty PATH-less env cannot find gh: the same failure as a machine without it
    const result = spawnSync(
      process.execPath,
      [HOLD_CLI, 'on', '--wave', 'e2e', '--reason', 'check'],
      {
        env: { CLAW_HOLD_FILE: file, PATH: dir, SystemRoot: process.env.SystemRoot ?? '' },
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 5, result.stderr);
    assert.match(result.stdout, /NOT set/);
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).wave, 'e2e');
    const off = spawnSync(process.execPath, [HOLD_CLI, 'off', '--local-only'], {
      env: { CLAW_HOLD_FILE: file, PATH: dir, SystemRoot: process.env.SystemRoot ?? '' },
      encoding: 'utf8',
    });
    assert.equal(off.status, 0, off.stderr);
    assert.equal(existsSync(file), false);
  } finally {
    cleanup();
  }
});
