import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { changedServices, listServices, select } from '../qa/start-check-services.mjs';

const services = ['agent-service', 'auth-service'];
const sha = 'a'.repeat(40);
const workflow = readFileSync(
  new URL('../../.github/workflows/start-check.yml', import.meta.url),
  'utf8',
);

test('every service with a production Dockerfile is listed, and no other app', () => {
  const all = listServices();
  assert.ok(all.includes('agent-service') && all.includes('thread-generation-service'));
  assert.ok(all.includes('convert-worker') && all.includes('security-watchdog'));
  assert.ok(!all.includes('frontend') && !all.includes('coding-agent'));
});

test('only a change in the service folder selects it', () => {
  const files = ['apps/claw-agent-service/src/main.ts', 'packages/shared-auth/src/index.ts'];
  assert.deepEqual(changedServices(files, services), ['agent-service']);
  assert.deepEqual(changedServices(['packages/shared-auth/src/index.ts'], services), []);
  assert.deepEqual(changedServices(['apps/claw-auth-service/CLAUDE.md'], services), []);
});

test('the nightly run takes all; a push with nothing to compare takes none', () => {
  const diff = () => ['apps/claw-auth-service/prisma/contract.prisma'];
  assert.deepEqual(select(['--all'], services, diff), services);
  assert.deepEqual(select([sha, sha], services, diff), ['auth-service']);
  assert.deepEqual(select(['0'.repeat(40), sha], services, diff), []);
  assert.deepEqual(select(['--output=x', sha], services, diff), []);
  const broken = () => {
    throw new Error('unknown revision');
  };
  assert.deepEqual(select([sha, sha], services, broken), []);
});

test('the workflow is advisory: apart from CI, read only, no secret, bounded', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(workflow, /secrets\.|pull_request|: write/);
  assert.match(workflow, /max-parallel: 4/);
  assert.match(workflow, /timeout-minutes:/);
  assert.match(workflow, /::warning /);
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(!ci.includes('start-service-image'), 'the release must not wait for the start check');
});
