import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planRootChecks } from '../affected/root-checks.mjs';
import { lintWorkflows } from '../gates/workflow-lint.mjs';

const runner = (results) => {
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    return { status: results[calls.at(-1)] ?? 0 };
  };
  return { run, calls };
};

test('a workflow change plans the workflow check before a push, not before a commit', () => {
  const names = (options) =>
    planRootChecks(['.github/workflows/ci.yml'], [], options).tasks.map((t) => t.name);
  assert.deepEqual(names({ includeTooling: true }), ['workflow-lint']);
  assert.deepEqual(names({}), []);
});

test('a change outside the workflows does not plan it', () => {
  const { tasks } = planRootChecks(['docs/a.md'], [], { includeTooling: true });
  assert.deepEqual(tasks, []);
});

test('an actionlint finding fails the check', () => {
  assert.equal(lintWorkflows(runner({ actionlint: 1 }).run), 1);
});

test('a killed actionlint fails the check', () => {
  const run = (cmd, args) => ({ status: args.length > 0 ? 0 : null });
  assert.equal(lintWorkflows(run), 1);
});

test('without shellcheck it says SKIPPED and does not run a weaker check', () => {
  const { run, calls } = runner({ 'shellcheck --version': 1 });
  assert.equal(lintWorkflows(run), 0);
  assert.ok(!calls.includes('actionlint'));
});
