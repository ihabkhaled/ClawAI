// The claim check of the incident intake's adversarial suite (B4 plan, package P8).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import {
  B4_GROUPS,
  CATALOG,
  catalogCases,
  checkClaims,
  checkRepository,
  readSpec,
  SERVICE_DIR,
} from '../incident/adversarial-suite.mjs';
import { repoPath } from '../lib/repo.mjs';

const yaml = createRequire(import.meta.url)('js-yaml');
const CHECK_STEP = 'Adversarial intake cases are claimed (incident service only)';
const REASON = 'needs a real nginx in front of the service';
const FILE = 'src/__tests__/intake.spec.ts';
const SPEC = "it('refuses a forged batch', () => {});\nit('refuses a replay', () => {});\n";

/** One case per B4 group, plus a group of a later batch that must not be asked for. */
const catalog = [...B4_GROUPS, 'HEAL']
  .map((name, index) => {
    const id = `ADV-00${String(index + 1)}`;
    return `### ${name}: Title (${id} to ${id}, 1 cases)\n\n| Id | Given |\n| ${id} | x |\n`;
  })
  .join('\n');
const claimed = { tests: [{ file: FILE, title: 'refuses a forged batch' }] };
const complete = {
  'ADV-001': claimed,
  'ADV-002': { tests: [{ file: FILE, title: 'refuses a replay' }] },
  'ADV-003': { notCovered: REASON },
  'ADV-004': claimed,
  'ADV-005': claimed,
};
const check = (cases, source = SPEC) =>
  checkClaims({ catalog, cases, readSource: (file) => (file === FILE ? source : null) });
const problemsWith = (claim, source) =>
  check({ ...complete, 'ADV-001': claim }, source).problems.filter((p) => p.startsWith('ADV-001'));

test('a full set of claims passes and says what is not covered', () => {
  const result = check(complete);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.notCovered, ['ADV-003']);
  assert.deepEqual(result.files, [FILE]);
  assert.equal(result.owed.length, B4_GROUPS.length);
});

test('a case nobody claims fails', () => {
  const { 'ADV-002': _dropped, ...rest } = complete;
  assert.match(check(rest).problems.join('\n'), /^ADV-002: no test claims it/u);
});

test('a claimed case whose test or file is gone fails', () => {
  const renamed = { tests: [{ file: FILE, title: 'an old name' }] };
  const moved = { tests: [{ file: 'src/__tests__/gone.spec.ts', title: 'refuses a replay' }] };
  assert.match(problemsWith(renamed)[0], /has no test "an old name"/u);
  assert.match(problemsWith(moved)[0], /does not exist/u);
});

test('a test that is skipped, focused, to do or expected to fail claims nothing', () => {
  for (const call of ['it.skip', 'it.todo', 'it.only', 'it.fails', 'it.concurrent.skip', 'xit']) {
    const source = `${call}('refuses a forged batch', () => {});`;
    assert.match(problemsWith(claimed, source)[0], /may not run/u, call);
  }
  const block = `describe.skip('all', () => { ${SPEC} });`;
  assert.match(problemsWith(claimed, block)[0], /describe\.skip/u);
});

test('a title in a comment, a describe or a plain string is not a test', () => {
  for (const source of [
    "// it('refuses a forged batch', () => {});",
    "/* it('refuses a forged batch', () => {}); */",
    "describe('refuses a forged batch', () => {});",
    "const title = 'refuses a forged batch';",
  ]) {
    assert.match(problemsWith(claimed, source)[0], /has no test/u, source);
  }
});

test('titles of tables, escapes, template literals and wrapped calls are read', () => {
  const source = [
    "it.each([['a', 1], ['b)', 2]])('table %s', () => {});",
    "it('the user\\'s key', () => {});",
    'test(`template`, () => {});',
    "it(\n  'wrapped',\n  async () => {},\n);",
    "it('says it.skip in words', () => {});",
  ].join('\n');
  const { skips, titles } = readSpec(source);
  assert.equal(skips, undefined);
  assert.deepEqual(
    [...titles],
    ['table %s', "the user's key", 'template', 'wrapped', 'says it.skip in words'],
  );
});

test('an excuse, a double claim, an empty claim and a foreign id fail', () => {
  assert.match(problemsWith({ notCovered: 'later' })[0], /needs a real reason/u);
  assert.match(problemsWith({ ...claimed, notCovered: REASON })[0], /both claimed and/u);
  assert.match(problemsWith({ tests: [] })[0], /name its tests/u);
  assert.match(problemsWith({ tests: [{ file: FILE }] })[0], /"file" and a "title"/u);
  for (const id of ['ADV-006', 'ADV-999'])
    assert.match(check({ ...complete, [id]: claimed }).problems[0], /is not a B4 case/u);
});

test('a claim can only name a spec file of the service', () => {
  for (const file of ['../claw-chat-service/src/a.spec.ts', 'src/../../b.spec.ts', 'src/a.ts'])
    assert.match(
      problemsWith({ tests: [{ file, title: 'refuses a replay' }] })[0],
      /not a spec file/u,
    );
});

test('a catalog that lost a row or a group is an error, not a smaller suite', () => {
  assert.throws(() => catalogCases(catalog.replace('| ADV-003 | x |', '')), /FLOOD.*found 0/u);
  const withoutKill = catalog.replace('### KILL:', '### OTHER:');
  const { problems } = checkClaims({
    catalog: withoutKill,
    cases: complete,
    readSource: () => SPEC,
  });
  assert.ok(problems.includes('catalog: group KILL is gone'));
});

test('the real catalog has the 113 B4 cases', () => {
  const groups = catalogCases(readFileSync(repoPath(CATALOG), 'utf8'));
  assert.equal(B4_GROUPS.flatMap((name) => groups.get(name)).length, 113);
});

test('the real claims are complete', () => {
  assert.deepEqual(checkRepository().problems, []);
});

test('CI checks the claims in the required test job, for the incident service only', () => {
  const ci = yaml.load(readFileSync(repoPath('.github', 'workflows', 'ci.yml'), 'utf8'));
  const { steps } = ci.jobs.test;
  const at = steps.findIndex((step) => step.name === CHECK_STEP);
  assert.ok(at > steps.findIndex((step) => step.name === 'Test with coverage'));
  assert.equal(steps[at].run, 'node tools/incident/adversarial-suite.mjs check');
  assert.ok(steps[at].if.includes(`matrix.dir == '${SERVICE_DIR}'`));
  assert.ok(ci.jobs['ci-success'].needs.includes('test'));
});
