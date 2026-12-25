import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { checks, runChecks } from '../gates/commit-quality.mjs';
import { squashProblems } from '../knowledge/docs-impact.mjs';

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

test('on main a paperwork problem warns, and a mandatory one still fails', () => {
  const jobs = checks('a'.repeat(40), 'b'.repeat(40));
  const failing =
    (...labels) =>
    (args) =>
      jobs.some(([label, ...rest]) => labels.includes(label) && rest.join() === args.join())
        ? 1
        : 0;
  const paperwork = ['docs:impact', 'audit snapshot', 'knowledge integrity'];
  assert.deepEqual(runChecks(jobs, failing(...paperwork), { onMain: true }), paperwork);
  for (const label of ['QA evidence', 'workspace pins'])
    assert.throws(() => runChecks(jobs, failing(label), { onMain: true }), new RegExp(label, 'u'));
  // Before a merge, and for a commit a workflow writes, everything still fails.
  for (const label of paperwork)
    assert.throws(() => runChecks(jobs, failing(label)), new RegExp(label, 'u'));
});

test('only a push to main uses the warning mode', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /MODE: \$\{\{ github\.event_name == 'push' && '--main' \|\| '' \}\}/u);
  assert.match(ci, /commit-quality\.mjs "\$BASE" "\$HEAD_SHA" \$\{MODE:\+"\$MODE"\}/u);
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

test('a pull request whose title and body carry no Docs: line fails before the squash merge', () => {
  const files = ['rules/63-docs-move-with-code.md'];
  assert.match(
    squashProblems('chore(deps): bump a', 'Bumps a.', files).join(),
    /no `Docs:` trailer/u,
  );
  assert.match(squashProblems('fix: x', null, files).join(), /no `Docs:` trailer/u);
  assert.match(squashProblems('fix: x', 'Docs:\r\n', files).join(), /not a valid trailer/u);
  assert.deepEqual(squashProblems('fix: x', 'Why.\r\n\r\nDocs: updated rules/63\r\n', files), []);
});

test('CI checks the squash message of a pull request, read live, never from the event text', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const job = ci.slice(ci.indexOf('  commit-quality:'), ci.indexOf('  dependency-direction:'));
  assert.match(job, /pull-requests: read/u);
  assert.match(job, /github\.event_name == 'pull_request'/u);
  assert.match(job, /gh api "repos\/\$GITHUB_REPOSITORY\/pulls\/\$PR"/u);
  assert.match(job, /docs-impact\.mjs --squash "\$BASE" "\$HEAD_SHA"/u);
  assert.doesNotMatch(job, /github\.event\.pull_request\.(?:title|body)/u);
});
