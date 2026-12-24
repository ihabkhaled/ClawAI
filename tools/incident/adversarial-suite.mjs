#!/usr/bin/env node
// Every B4 case of the Wolverine adversarial catalog is claimed by a real test of
// claw-incident-service, or is listed as not covered with a reason. A case is never silently
// missing, and a claim whose test was renamed, deleted or skipped fails.
//
//   node tools/incident/adversarial-suite.mjs check   the claim check (CI, milliseconds, no install)
//   node tools/incident/adversarial-suite.mjs run     the check, then only the claimed spec files
//
// It proves the claims, not the results: in CI the step before it runs the whole suite of the service.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { npmInvocation } from '../lib/npm.mjs';
import { isMain, REPO_ROOT } from '../lib/repo.mjs';

export const SERVICE_DIR = 'apps/claw-incident-service';
export const CATALOG = 'docs/16-quality-engineering/wolverine-adversarial-suite-catalog.md';
export const CLAIMS = `${SERVICE_DIR}/adversarial-cases.json`;

/** The catalog groups batch B4 must answer for (B4 plan, section 5). */
export const B4_GROUPS = ['AUTH', 'REPLAY', 'FLOOD', 'INJ', 'KILL'];

const GROUP_HEADING = /^### ([A-Z]+): .*\(ADV-\d{3} to ADV-\d{3}, (\d+) cases\)$/u;
const CASE_ROW = /^\| (ADV-\d{3})\s*\|/u;
const SPEC_FILE = /^src\/(?!.*\.\.)[\w./-]+\.spec\.ts$/u;
const MIN_REASON_LENGTH = 20;

const COMMENTS_AND_STRINGS =
  /\/\*[\s\S]*?\*\/|\/\/.*$|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/gmu;
/** Anything that can leave a test in the file and out of the run, or turn its failure into a pass. */
const NOT_REALLY_RUN =
  /\b(?:it|test|describe|suite)\.(?:\w+\.)*(?:skip|skipIf|runIf|todo|only|fails)\b|\b(?:xit|xtest|xdescribe)\b/u;
/** `it('title',` and `it.each(table)('title',`. */
const TEST_TITLE =
  /(?:\b(?:it|test)(?:\.(?:concurrent|sequential))?|[)`])\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1\s*,/gu;

/** The case ids of each group. Throws when a heading and its rows disagree, so a lost row is seen. */
export function catalogCases(markdown) {
  const groups = new Map();
  let current;
  for (const line of markdown.split(/\r?\n/u)) {
    const heading = GROUP_HEADING.exec(line);
    if (heading) {
      current = { declared: Number(heading[2]), ids: [] };
      groups.set(heading[1], current);
    } else if (/^#{1,3} /u.test(line)) {
      current = undefined;
    }
    const id = CASE_ROW.exec(line)?.[1];
    if (id && current) current.ids.push(id);
  }
  for (const [name, { declared, ids }] of groups) {
    if (ids.length !== declared || new Set(ids).size !== declared)
      throw new Error(
        `catalog group ${name}: the heading says ${declared} cases, found ${ids.length}`,
      );
  }
  return new Map([...groups].map(([name, { ids }]) => [name, ids]));
}

/** What a spec file really runs: its test titles, or the reason none of them can be trusted. */
export function readSpec(source) {
  const code = source.replace(COMMENTS_AND_STRINGS, (token) =>
    token.startsWith('/') ? '' : token,
  );
  const withoutStrings = code.replace(COMMENTS_AND_STRINGS, "''");
  return {
    skips: NOT_REALLY_RUN.exec(withoutStrings)?.[0],
    titles: new Set(
      [...code.matchAll(TEST_TITLE)].map((match) => match[2].replace(/\\(.)/gu, '$1')),
    ),
  };
}

function testProblems(id, test, readSource) {
  if (typeof test?.file !== 'string' || typeof test.title !== 'string')
    return [`${id}: each test needs a "file" and a "title"`];
  if (!SPEC_FILE.test(test.file))
    return [`${id}: ${test.file} is not a spec file under src/ of the service`];
  const source = readSource(test.file);
  if (source === null) return [`${id}: ${test.file} does not exist`];
  const { skips, titles } = readSpec(source);
  if (skips) return [`${id}: ${test.file} uses ${skips}, so its tests may not run`];
  if (!titles.has(test.title)) return [`${id}: ${test.file} has no test "${test.title}"`];
  return [];
}

function caseProblems(id, claim, readSource) {
  const tests = claim.tests ?? [];
  const reason = claim.notCovered;
  if (!Array.isArray(tests)) return [`${id}: "tests" must be a list`];
  if (reason === undefined) {
    if (tests.length === 0) return [`${id}: name its tests, or say why it is not covered`];
    return tests.flatMap((test) => testProblems(id, test, readSource));
  }
  if (tests.length > 0) return [`${id}: is both claimed and listed as not covered`];
  if (typeof reason !== 'string' || reason.trim().length < MIN_REASON_LENGTH)
    return [`${id}: "notCovered" needs a real reason`];
  return [];
}

/**
 * @param {object} input
 * @param {string} input.catalog                        the catalog, as markdown
 * @param {Record<string, object>} input.cases          the "cases" object of the claims file
 * @param {(file: string) => string | null} input.readSource  a spec file, relative to the service
 */
export function checkClaims({ catalog, cases, readSource }) {
  const groups = catalogCases(catalog);
  const missingGroups = B4_GROUPS.filter((name) => !groups.has(name));
  const owed = B4_GROUPS.flatMap((name) => groups.get(name) ?? []);
  const known = new Set(owed);
  const problems = [
    ...missingGroups.map((name) => `catalog: group ${name} is gone`),
    ...Object.keys(cases)
      .filter((id) => !known.has(id))
      .map((id) => `${id}: is not a B4 case of the catalog`),
    ...owed.flatMap((id) =>
      Object.hasOwn(cases, id)
        ? caseProblems(id, cases[id] ?? {}, readSource)
        : [`${id}: no test claims it and it is not listed as not covered`],
    ),
  ];
  const notCovered = owed.filter((id) => cases[id]?.notCovered !== undefined);
  const files = owed.flatMap((id) => (cases[id]?.tests ?? []).map((test) => test?.file));
  return { files: [...new Set(files)].sort(), notCovered, owed, problems };
}

function readOrNull(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function checkRepository(root = REPO_ROOT) {
  const claims = readOrNull(join(root, CLAIMS));
  if (claims === null) throw new Error(`${CLAIMS} does not exist`);
  return checkClaims({
    catalog: readFileSync(join(root, CATALOG), 'utf8'),
    cases: JSON.parse(claims).cases ?? {},
    readSource: (file) => readOrNull(join(root, SERVICE_DIR, file)),
  });
}

function runClaimedSpecs(files) {
  const { name } = JSON.parse(readFileSync(join(REPO_ROOT, SERVICE_DIR, 'package.json'), 'utf8'));
  const testArgs = ['run', 'test', `--workspace=${name}`, '--', ...files];
  const [command, args, options] = npmInvocation(testArgs);
  return spawnSync(command, args, { ...options, cwd: REPO_ROOT, stdio: 'inherit' }).status ?? 1;
}

function main(mode = 'check') {
  if (mode !== 'check' && mode !== 'run') {
    console.error('usage: node tools/incident/adversarial-suite.mjs check|run');
    return 2;
  }
  const { files, notCovered, owed, problems } = checkRepository();
  if (problems.length > 0) {
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error(`Adversarial suite: ${problems.length} problem(s). Fix ${CLAIMS} or the test.`);
    return 1;
  }
  console.log(
    `Adversarial suite (B4): ${owed.length} cases, ${owed.length - notCovered.length} claimed by ` +
      `tests in ${files.length} spec files, ${notCovered.length} NOT COVERED: ` +
      (notCovered.join(', ') || 'none'),
  );
  return mode === 'run' ? runClaimedSpecs(files) : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv[2]);
