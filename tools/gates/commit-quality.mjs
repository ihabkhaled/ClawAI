// No npm install required. Use the submitted commit range for trailers and
// evidence and the actual checkout for tree checks (the merge result in PR CI).
import { spawnSync } from 'node:child_process';
import { isMain } from '../lib/repo.mjs';

// Owner decision 2026-12-25: a commit on main cannot be edited, so a missing document line or a stale
// generated file must not stop a release. It fails the pull request and only warns on main.
const WARN_ON_MAIN = new Set(['docs:impact', 'audit snapshot', 'knowledge integrity']);

export function checks(base, head, automation = false) {
  if (![base, head].every((ref) => /^[0-9a-f]{40}$/u.test(ref) && !/^0+$/u.test(ref)))
    throw Error('Two real commit SHAs are required');
  const range = base + '..' + head;
  const steps = [
    ['docs:impact', 'tools/knowledge/docs-impact.mjs', '--range', range],
    ['QA evidence', 'tools/qa/evidence.mjs', 'check', '--range', range],
    ['audit snapshot', 'tools/audit/index.mjs', '--check'],
    ['knowledge integrity', 'tools/knowledge/verify.mjs'],
    [
      'workspace pins',
      '--test',
      'tools/__tests__/workspace-versions.test.mjs',
      'tools/__tests__/dockerfile-locked-install.test.mjs',
      'tools/__tests__/hoisted-test-environment.test.mjs',
    ],
  ];
  if (automation)
    steps.push([
      'dependency direction',
      'tools/deps/no-downgrade.mjs',
      '--base=' + base,
      '--head=' + head,
      '--lockfile',
    ]);
  return steps;
}

export function runChecks(
  steps,
  run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status,
  { onMain = false } = {},
) {
  const failed = [];
  for (const [label, ...args] of steps) {
    console.log('Checking ' + label);
    if (run(args) !== 0) failed.push(label);
  }
  const warned = onMain ? failed.filter((label) => WARN_ON_MAIN.has(label)) : [];
  for (const label of warned)
    console.log(`::warning title=${label}::Not a release blocker. Fix it in the next commit.`);
  const blocking = failed.filter((label) => !warned.includes(label));
  if (blocking.length) throw Error('Failed checks: ' + blocking.join(', '));
  return warned;
}

if (isMain(import.meta.url)) {
  const [base, head, mode] = process.argv.slice(2);
  runChecks(checks(base, head, mode === '--automation'), undefined, { onMain: mode === '--main' });
}
