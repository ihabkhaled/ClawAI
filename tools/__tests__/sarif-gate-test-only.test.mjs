import assert from 'node:assert/strict';
import { test } from 'node:test';

import { partitionFindings } from '../security/sarif-gate.mjs';

// Owner decision 2026-11-30: a code-scanning finding in a file that never ships (a test, or a local QA script an
// operator runs by hand) is reported but does not stop a release. Everything else still blocks.
const finding = (path) => ({ rule: 'js/reflected-xss', path, text: `js/reflected-xss  ${path}:1` });

const TEST_ONLY = [
  'apps/claw-file-service/src/common/utilities/__tests__/request-body-admission.utility.spec.ts',
  'apps/claw-frontend/src/utilities/__tests__/support/world.ts',
  'apps/claw-chat-service/src/modules/chat-messages/send.spec.ts',
  'apps/claw-frontend/src/components/button.test.tsx',
  'tools/__tests__/release-notes.test.mjs',
  'scripts/qa/live-shared-meter-m3.mjs',
  'scripts/qa-lab/video-restart-live.mjs',
];

const SHIPS_OR_RUNS_IN_CI = [
  'apps/claw-live-service/src/common/utilities/pinned-request.utility.ts',
  'apps/claw-chat-service/src/modules/spec.ts',
  'apps/claw-research-service/src/modules/test/latest.ts',
  'apps/claw-auth-service/src/modules/__tests__helpers/login.ts',
  'packages/shared-utilities/src/http-client/fetch-client.utility.ts',
  'scripts/deploy-prod.sh',
  'scripts/qa.mjs',
  'tools/security/sarif-gate.mjs',
  '.github/workflows/ci.yml',
  '',
];

test('a finding in a test file or a local QA script warns instead of blocking', () => {
  const { blocking, testOnly } = partitionFindings(TEST_ONLY.map(finding), []);

  assert.deepEqual(blocking, []);
  assert.equal(testOnly.length, TEST_ONLY.length);
});

test('a finding in anything that ships, or that runs in CI or deploy, still blocks', () => {
  const { blocking, testOnly } = partitionFindings(SHIPS_OR_RUNS_IN_CI.map(finding), []);

  assert.deepEqual(
    blocking.map((f) => f.path),
    SHIPS_OR_RUNS_IN_CI,
  );
  assert.deepEqual(testOnly, []);
});

test('a path that climbs out of a test folder is not treated as a test file', () => {
  const { blocking } = partitionFindings([finding('scripts/qa/../deploy-prod.mjs')], []);

  assert.equal(blocking.length, 1);
});

test('an accepted finding stays accepted wherever it is', () => {
  const accepted = [{ rule: 'js/reflected-xss', path: TEST_ONLY[0] }];
  const { blocking, known, testOnly } = partitionFindings([finding(TEST_ONLY[0])], accepted);

  assert.deepEqual([blocking.length, known.length, testOnly.length], [0, 1, 0]);
});
