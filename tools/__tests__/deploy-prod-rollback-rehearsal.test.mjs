// The rollback rehearsal of scripts/deploy-prod.sh. It lives beside deploy-prod.test.mjs so that
// `npm run knowledge:test:rehearsal` runs it in parallel with the (longer) end-to-end rehearsal there.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';
// Same limit as the end-to-end rehearsal in deploy-prod.test.mjs: past 7 minutes it is hung. A real daemon builds
// images and waits for real healthchecks: 12 minutes were measured, 25 is hung.
const REHEARSAL_TIMEOUT_MS = 420_000;
const REAL_DOCKER_TIMEOUT_MS = 1_500_000;

// A failed deployment used to leave the broken image under :latest and the
// broken containers running (v1.239.0, auth-service down until the next
// release). The behaviour is proven by this rehearsal: the real deployer, a
// fake daemon. The same file runs against a real daemon when
// CLAW_DEPLOY_DOCKER_REHEARSAL=1 (about twelve minutes, opt-in).
function runRollbackRehearsal(fake) {
  const result = spawnSync(bashBinary, ['tools/__tests__/deploy-prod-rollback-e2e.sh'], {
    encoding: 'utf8',
    cwd: repoPath(),
    timeout: fake ? REHEARSAL_TIMEOUT_MS : REAL_DOCKER_TIMEOUT_MS,
    killSignal: 'SIGKILL',
    env: { ...process.env, CLAW_ROLLBACK_REHEARSAL_FAKE: fake ? '1' : '0' },
  });
  if (result.error || result.status !== 0) {
    process.stderr.write(String(result.stdout ?? ''));
    process.stderr.write(String(result.stderr ?? ''));
  }
  assert.equal(result.error?.code, undefined, result.error?.message);
  assert.equal(result.status, 0, 'the rollback rehearsal reported a failing assertion');
  assert.match(result.stdout, /\n\d+ passed, 0 failed/u);
}

test(
  'end-to-end rehearsal: a failed deployment puts the previous images back',
  {
    skip:
      process.platform === 'win32'
        ? 'Unix deployment rehearsal is unsafe with Windows Git and bash /tmp paths'
        : false,
  },
  () => runRollbackRehearsal(true),
);

test(
  'end-to-end rehearsal: the same rollback against a real Docker daemon',
  {
    skip:
      process.env.CLAW_DEPLOY_DOCKER_REHEARSAL === '1'
        ? false
        : 'opt-in: CLAW_DEPLOY_DOCKER_REHEARSAL=1',
  },
  () => runRollbackRehearsal(false),
);

// A service that is NEW in the failed release is absent from the previous compose file, so the rollback removes the
// containers the release created for it instead of trying to `up` it. The decision is this function; the full
// behaviour is the "NEW in the failed release" scenario of the rehearsal above.
test('compose_defines_service tells a new service from one the previous release had', () => {
  const script = readFileSync(repoPath('scripts/deploy-prod.sh'), 'utf8');
  const start = script.indexOf('compose_defines_service() {');
  assert.notEqual(start, -1, 'the helper exists');
  const body = script.slice(start, script.indexOf('\n}\n', start) + 3);
  const dir = mkdtempSync(path.join(tmpdir(), 'claw-compose-'));
  try {
    const compose = path.join(dir, 'compose.yml');
    writeFileSync(
      compose,
      'x-a: &a\n  k: v\nservices:\n  web:\n    image: web\n  worker:\n    image: w\nvolumes:\n  extra:\n',
    );
    const ask = (name) =>
      spawnSync(
        bashBinary,
        ['-c', `${body}\ncompose_defines_service "$1" "$2"`, 'bash', compose, name],
        {
          encoding: 'utf8',
        },
      ).status;
    assert.equal(ask('web'), 0);
    assert.equal(ask('worker'), 0, 'an image-only service counts too');
    assert.equal(ask('extra'), 1, 'a volume of the same name is not a service');
    assert.equal(ask('wor'), 1, 'a prefix is not a match');
    assert.match(script, /the containers it created were removed/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
