import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { checks, runChecks } from '../gates/commit-quality.mjs';

test('the automation gate checks the exact candidate and keeps independent failures visible', () => {
  const base = 'a'.repeat(40),
    head = 'b'.repeat(40);
  const jobs = checks(base, head, true);
  assert.ok(jobs[0].includes(base + '..' + head));
  assert.ok(jobs.at(-1).includes('--head=' + head));
  assert.throws(() => checks('0'.repeat(40), head));
  assert.throws(() => checks(base, '--help'));
  let called = 0;
  assert.throws(
    () => runChecks(jobs, () => (++called === 1 ? 1 : called === 3 ? null : 0)),
    /docs:impact, audit snapshot/u,
  );
  assert.equal(called, jobs.length);
});

test('CI requires commit quality, internal writers validate candidates before publication', () => {
  const load = (name) => readFileSync('.github/workflows/' + name + '.yml', 'utf8');
  const ci = load('ci');
  assert.match(
    ci,
    /ci-success:[\s\S]+needs:[\s\S]+commit-quality,[\s\S]+applies="[^"]* commit-quality /u,
  );
  for (const name of ['release', 'dependency-remediation']) {
    const flow = load(name);
    assert.match(
      flow,
      /git commit[\s\S]+commit-quality\.mjs "\$\(git rev-parse HEAD\^\)" "\$\(git rev-parse HEAD\)" --automation[\s\S]+git push origin HEAD/u,
    );
  }
  const reporter = load('pr-feedback');
  assert.match(reporter, /workflow_run:/u);
  assert.match(reporter, /ref: \$\{\{ github\.sha \}\}/u);
  assert.doesNotMatch(
    reporter,
    /contents: write|pull_request_target|download-artifact|npm (?:ci|install)/u,
  );
});
