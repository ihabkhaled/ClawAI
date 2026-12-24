import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnose, report } from '../gates/pr-feedback.mjs';

const repo = 'example/fixture';
const sha = '1'.repeat(40);
const run = {
  id: 123,
  name: 'CI',
  run_attempt: 1,
  event: 'pull_request',
  conclusion: 'failure',
  head_sha: sha,
  head_branch: 'feature',
  head_repository: { id: 1 },
};
const pr = {
  number: 1,
  head: { sha, ref: 'feature', repo: { id: 1 } },
  base: { repo: { full_name: repo } },
  state: 'open',
};
const failed = {
  id: 12,
  name: 'Install',
  conclusion: 'failure',
  steps: [{ name: 'npm ci', conclusion: 'failure' }],
};
function fake({ current = pr, pulls = [pr], jobs = [failed], comments = [] } = {}) {
  const writes = [];
  return {
    writes,
    async list(path) {
      if (path.endsWith('/comments')) return comments;
      if (path.endsWith('/jobs')) return jobs;
      if (path.endsWith('/pulls')) return pulls;
      throw Error(path);
    },
    async log() {
      return 'npm error ERESOLVE\nnpm error Found: typescript@7.1.2\nnpm error peer typescript@">=4.8.4 <6.1.0" from @typescript-eslint/eslint-plugin@8.76.0\n@everyone injected [url](bad)';
    },
    async get() {
      return current;
    },
    async send(method, path, body) {
      writes.push({ method, path, body });
    },
  };
}

test('ERESOLVE identifies both versions without posting arbitrary logs', async () => {
  const api = fake();
  await report(run, repo, api);
  assert.equal(api.writes.length, 1);
  const [w] = api.writes;
  assert.equal(w.path, '/issues/1/comments');
  assert.match(w.body, /eslint-plugin.*8.76.0 requires typescript.*6\.1\.0.*7\.1\.2/u);
  assert.doesNotMatch(w.body, /injected|@everyone/u);
  assert.match(w.body, /runs\/123\/job\/12/u);
});
test('a stale lock points at its workspace and a TS error points at the call site', () => {
  assert.match(
    diagnose('deps', '  @xmldom/xmldom: ^0.9.12 -> 0.8.15  [package-lock.json apps/convert]'),
    /apps\/convert.*0.9.12.*0.8.15.*override/u,
  );
  assert.match(
    diagnose('Typecheck', 'src/index.ts(9,13): error TS2345: untrusted message'),
    /src\/index.ts:9 TS2345.*parameter/u,
  );
  assert.match(diagnose('docs:impact', ''), /Docs trailer/u);
});
test('report is idempotent, updates only our own comment and resolves after success', async () => {
  const first = fake();
  await report(run, repo, first);
  const comment = { id: 42, user: { login: 'github-actions[bot]' }, body: first.writes[0].body };
  const same = fake({ comments: [comment] });
  await report(run, repo, same);
  assert.equal(same.writes.length, 0);
  const api = fake({
    comments: [{ ...comment, user: { login: 'other' }, id: 9 }, comment],
    jobs: [],
  });
  await report({ ...run, conclusion: 'success' }, repo, api);
  assert.equal(api.writes[0].method, 'PATCH');
  assert.equal(api.writes[0].path, '/issues/comments/42');
  assert.match(api.writes[0].body, /passed/u);
});
test('skip closed, ambiguous, stale or mismatched PRs, quiet on initial success', async () => {
  for (const options of [
    { current: { ...pr, state: 'closed' } },
    { pulls: [pr, pr] },
    { current: { ...pr, head: { sha: 'other' } } },
    { pulls: [{ ...pr, head: { ...pr.head, repo: { id: 2 } } }] },
  ]) {
    const api = fake(options);
    await report(run, repo, api);
    assert.equal(api.writes.length, 0);
  }
  const api = fake({ jobs: [] });
  await report({ ...run, conclusion: 'success' }, repo, api);
  await report({ ...run, event: 'push' }, repo, api);
  assert.equal(api.writes.length, 0);
});
