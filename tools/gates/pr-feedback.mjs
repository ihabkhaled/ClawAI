// workflow_run runs trusted default-branch code only. Never evaluate PR code,
// install packages, download PR artifacts or copy raw logs into a comment.
import { readFileSync } from 'node:fs';
import { isMain } from '../lib/repo.mjs';

const names = ['CI', 'ai-native-os', 'Lighthouse', 'research-quality-benchmark'];
const advice = [
  [
    /docs:impact/u,
    'Add a Docs trailer to the offending commit and update the mapped guide. A pure version change is detected from its diff.',
  ],
  [
    /knowledge freshness|generated \.ai|audit snapshot/iu,
    'Regenerate with node tools/audit/index.mjs and npm run knowledge:build. Commit the generated diff.',
  ],
  [
    /integrity|knowledge:verify/iu,
    'Run npm run knowledge:verify and repair the first stale reference or generated file.',
  ],
  [/coverage/iu, 'Add assertions for changed branches and rerun the affected coverage suite.'],
  [
    /install|prepare/iu,
    'Reproduce with npm ci --ignore-scripts. Check peer ranges and root overrides before regenerating the lockfile.',
  ],
  [
    /move up/iu,
    'Compare workspace specs and root overrides. Rebuild the lockfile and run npm run deps:check -- --lockfile.',
  ],
  [
    /test|tooling/iu,
    'Run the failing suite in the named workspace and check the upgraded API against the failing assertion.',
  ],
  [
    /typecheck|build/iu,
    'Run npm run typecheck and update imports, types or call sites to match the new API.',
  ],
  [/lint/iu, 'Run npm run affected:lint and correct the reported violations.'],
  [
    /qa evidence/iu,
    'Record the test results with npm run qa:evidence:new and validate the evidence file.',
  ],
];

export function diagnose(label, log = '') {
  log = log
    .split('\n')
    .map((line) => line.slice(0, 2000))
    .join('\n');
  const conflict = log.split('Could not resolve dependency:').at(-1);
  const peer =
    /npm error +peer(?:Optional)? ([@\w./-]+)@"([0-9.x~^<>=|* -]+)" from ([@\w./-]+@[\d.]+)/u.exec(
      conflict,
    );
  if (peer && log.includes('ERESOLVE')) {
    const [, pkg, range, consumer] = peer;
    const found = /npm error Found: ([@\w./-]+)@([\d.]+)/u.exec(log);
    const version = found?.[1] === pkg ? ' (found ' + found[2] + ')' : '';
    return (
      consumer +
      ' requires ' +
      pkg +
      ' ' +
      range +
      version +
      '. Upgrade the peer consumer to a compatible release first or split the incompatible bump. Rebuild the lock and run npm ci.'
    );
  }
  const stale = / ([@\w./-]+): ([~^\d.]+) -> ([\d.]+) +\[package-lock\.json ([\w./-]+)\]/u.exec(
    log,
  );
  if (
    stale &&
    stale[1] === '@xmldom/xmldom' &&
    stale[2].startsWith('^0.9.') &&
    stale[3].startsWith('0.8.')
  )
    return (
      stale[4] +
      ' requests xmldom ' +
      stale[2] +
      ' but resolves ' +
      stale[3] +
      '. Align the root override and regenerate the lockfile. Replace DOMParser errorHandler objects with onError callbacks and test strict SVG rejection.'
    );
  if (stale)
    return (
      stale[4] +
      ' requests ' +
      stale[1] +
      ' ' +
      stale[2] +
      ' but the lock resolves ' +
      stale[3] +
      '. Align the root override and all workspace ranges, then run npm install --package-lock-only --ignore-scripts and npm ci.'
    );
  const ts = /([\w./-]{1,240}\.tsx?)\((\d+),\d+\): error TS(\d+)/u.exec(log);
  if (ts)
    return (
      ts[1] +
      ':' +
      ts[2] +
      ' TS' +
      ts[3] +
      '. ' +
      ({
        2305: 'Replace the removed export with the new public import.',
        2339: 'Update the missing member at this call site.',
        2345: 'Adapt the argument to the new parameter type.',
        2554: 'Update the arguments to the new function signature.',
      }[ts[3]] ?? 'Compare this call site with the upgraded library declarations.') +
      ' Re-run the workspace typecheck.'
    );
  return (
    advice.find(([pattern]) => pattern.test(label))?.[1] ??
    'Open the failing step for the first diagnostic. Correct the cause before merging.'
  );
}

const safeText = (value) =>
  String(value)
    .replace(/[^\w .,/():+-]/gu, ' ')
    .slice(0, 120);
const marker = (name) => '<!-- claw-pr-quality:' + name + ' -->';

export async function report(run, repo, api) {
  if (
    run.event !== 'pull_request' ||
    !names.includes(run.name) ||
    !['success', 'failure'].includes(run.conclusion)
  )
    return;
  const head = run.head_sha;
  if (!/^[a-f0-9]{40}$/u.test(head) || !Number.isSafeInteger(run.id))
    throw Error('Invalid workflow identifiers');
  const link = 'https://github.com/' + repo + '/actions/runs/' + run.id;
  const pulls = await api.list('/commits/' + head + '/pulls');
  const targets = pulls.filter(
    (p) =>
      p.state === 'open' &&
      p.head.sha === head &&
      p.head.repo?.id === run.head_repository?.id &&
      p.base.repo.full_name === repo &&
      p.head.ref === run.head_branch,
  );
  if (targets.length !== 1) return;
  const number = targets[0].number;
  const prefix = marker(run.name);
  const comments = await api.list('/issues/' + number + '/comments');
  const existing = comments.find(
    (c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(prefix),
  );
  const jobs = await api.list('/actions/runs/' + run.id + '/jobs');
  const failures = jobs.filter(
    (job) => job.conclusion === 'failure' || job.steps?.some((s) => s.conclusion === 'failure'),
  );
  if (!failures.length && run.conclusion === 'success' && !existing) return;
  const lines = [prefix, '**[' + run.name + '](' + link + ') · ' + head.slice(0, 10) + '**'];
  if (!failures.length)
    lines.push(
      run.conclusion === 'success'
        ? 'Checks passed on this revision.'
        : 'Run failed before a diagnostic was available. Open the run above.',
    );
  for (const job of failures.slice(0, 8)) {
    const step = job.steps?.find((s) => s.conclusion === 'failure');
    const label = safeText(job.name + ' / ' + (step?.name ?? 'check'));
    const log = await api.log(job.id).catch(() => '');
    lines.push(
      '- [' +
        label +
        '](' +
        link +
        '/job/' +
        job.id +
        ') — ' +
        diagnose(label, log).replaceAll('@', '&#64;'),
    );
  }
  if (failures.length > 8)
    lines.push('See the linked run for all ' + failures.length + ' failing jobs.');
  const body = lines.join('\n');
  const current = await api.get('/pulls/' + number);
  if (current.head.sha !== head || current.state !== 'open' || existing?.body === body) return;
  if (existing) await api.send('PATCH', '/issues/comments/' + existing.id, body);
  else await api.send('POST', '/issues/' + number + '/comments', body);
}

export function client(repo, token) {
  const endpoint = 'https://api.github.com/repos/' + repo;
  async function request(path, method = 'GET', body) {
    const response = await fetch(endpoint + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      body: body ? JSON.stringify({ body }) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error('GitHub API ' + method + ' returned ' + response.status);
    return response;
  }
  return {
    get: async (path) => (await request(path)).json(),
    send: async (method, path, body) => request(path, method, body),
    async list(path) {
      const all = [];
      for (let page = 1; ; page++) {
        const r = await request(path + '?per_page=100&page=' + page);
        const payload = await r.json();
        all.push(...(payload.jobs ?? payload));
        if (!r.headers.get('Link')?.includes('rel="next"')) return all;
      }
    },
    async log(id) {
      const r = await request('/actions/jobs/' + id + '/logs');
      let text = '';
      for await (const chunk of r.body) {
        text += Buffer.from(chunk).toString('utf8');
        if (text.length > 2_000_000) break;
      }
      return text;
    },
  };
}

if (isMain(import.meta.url)) {
  const { GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
  await report(event.workflow_run, GITHUB_REPOSITORY, client(GITHUB_REPOSITORY, GH_TOKEN));
}
