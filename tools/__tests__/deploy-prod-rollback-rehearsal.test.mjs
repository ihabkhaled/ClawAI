// The rollback rehearsal of scripts/deploy-prod.sh. It lives beside deploy-prod.test.mjs so that
// `npm run knowledge:test:rehearsal` runs it in parallel with the (longer) end-to-end rehearsal there.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';
// Same limit as the end-to-end rehearsal in deploy-prod.test.mjs: past 7 minutes it is hung.
const REHEARSAL_TIMEOUT_MS = 420_000;

// A failed deployment used to leave the broken image under :latest and the
// broken containers running (v1.239.0, auth-service down until the next
// release). The behaviour is proven by this rehearsal: the real deployer, a
// fake daemon. The same file runs against a real daemon when
// CLAW_DEPLOY_DOCKER_REHEARSAL=1 (about three minutes, opt-in).
function runRollbackRehearsal(fake) {
  const result = spawnSync(bashBinary, ['tools/__tests__/deploy-prod-rollback-e2e.sh'], {
    encoding: 'utf8',
    cwd: repoPath(),
    timeout: REHEARSAL_TIMEOUT_MS,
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
