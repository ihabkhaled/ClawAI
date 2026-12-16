import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { groupByWorkspace, oxlintArgs } from '../lint/lint-files.mjs';
import { oxlintCodeToEslintRule, parseOxlintCode } from '../lint/oxlint/rule-ids.mjs';
import clawPlugin from '../lint/oxlint/claw-plugin.mjs';
import frontendPlugin from '../../apps/claw-frontend/oxlint-frontend-plugin.mjs';
import {
  applyAllowlist,
  checkCoverage,
  compareFindings,
  expandRepeats,
  loadFixtures,
  readAllowlist,
  readUntriggerable,
} from '../lint/parity.mjs';
import { repoPath } from '../lib/repo.mjs';
import { engineDifferences, withoutEngineDifferences } from '../lint/ratchet.mjs';

// The parity tool is what lets Oxlint replace ESLint without anyone trusting it blindly. These
// tests pin its own behaviour; the full run (`node tools/lint/parity.mjs all`) is the proof.

test('an Oxlint code maps back to the ESLint rule id the baseline and configs use', () => {
  assert.equal(oxlintCodeToEslintRule('eslint(no-console)'), 'no-console');
  assert.equal(
    oxlintCodeToEslintRule('typescript(no-explicit-any)'),
    '@typescript-eslint/no-explicit-any',
  );
  assert.equal(
    oxlintCodeToEslintRule('typescript-eslint(no-explicit-any)'),
    '@typescript-eslint/no-explicit-any',
  );
  assert.equal(
    oxlintCodeToEslintRule('unicorn(prefer-node-protocol)'),
    'unicorn/prefer-node-protocol',
  );
  assert.equal(oxlintCodeToEslintRule('import(first)'), 'import-x/first');
  assert.equal(oxlintCodeToEslintRule('jsx-a11y(alt-text)'), 'jsx-a11y/alt-text');
  assert.equal(oxlintCodeToEslintRule('react(jsx-key)'), 'react/jsx-key');
  assert.equal(
    oxlintCodeToEslintRule('security(detect-object-injection)'),
    'security/detect-object-injection',
  );
  assert.equal(oxlintCodeToEslintRule('claw(no-restricted-syntax)'), 'no-restricted-syntax');
  assert.equal(oxlintCodeToEslintRule('claw(prefer-ternary)'), 'unicorn/prefer-ternary');
  assert.equal(
    oxlintCodeToEslintRule('claw(consistent-type-imports)'),
    '@typescript-eslint/consistent-type-imports',
  );
  assert.equal(oxlintCodeToEslintRule('frontend(react-prop-types)'), 'react/prop-types');
  assert.equal(oxlintCodeToEslintRule(undefined), '(parse)');
  assert.deepEqual(parseOxlintCode('eslint(no-console)'), { scope: 'eslint', rule: 'no-console' });
});

test('the TypeScript-aware Oxlint rules that carry a core name are the typescript-eslint rules', () => {
  for (const name of ['no-shadow', 'no-unused-vars', 'default-param-last', 'no-loop-func']) {
    assert.equal(oxlintCodeToEslintRule(`eslint(${name})`), `@typescript-eslint/${name}`);
  }
  assert.equal(
    oxlintCodeToEslintRule('eslint(eqeqeq)'),
    'eqeqeq',
    'other core rules keep their name',
  );
});

test('every rule of the Oxlint JS plugins maps to an ESLint id, so no finding keeps a plugin name', () => {
  for (const [scope, plugin] of [
    ['claw', clawPlugin],
    ['frontend', frontendPlugin],
  ]) {
    const names = Object.keys(plugin.rules);
    assert.ok(names.length >= 3);
    for (const name of names) {
      const id = oxlintCodeToEslintRule(`${scope}(${name})`);
      assert.ok(
        !id.startsWith(`${scope}/`),
        `${scope}/${name} has no ESLint id in tools/lint/oxlint/rule-ids.mjs`,
      );
    }
  }
});

test('findings only one tool has are differences; same rule on another line is only "moved"', () => {
  const f = (rule, line, severity = 2, file = 'a.ts') => ({
    file,
    rule,
    line,
    severity,
    message: '',
  });
  const same = compareFindings([f('no-console', 3)], [f('no-console', 3)]);
  assert.deepEqual(same, { differences: [], moved: [] });

  const onlyOne = compareFindings([f('no-console', 3), f('eqeqeq', 9)], [f('no-console', 3)]);
  assert.deepEqual(
    onlyOne.differences.map((d) => [d.kind, d.rule, d.line]),
    [['eslint-only', 'eqeqeq', 9]],
  );
  const other = compareFindings([], [f('eqeqeq', 9)]);
  assert.deepEqual(
    other.differences.map((d) => d.kind),
    ['oxlint-only'],
  );

  const shifted = compareFindings([f('no-shadow', 3, 1)], [f('no-shadow', 4, 1)]);
  assert.equal(shifted.differences.length, 0);
  assert.equal(shifted.moved.length, 1);

  const severity = compareFindings([f('no-shadow', 3, 1)], [f('no-shadow', 3, 2)]);
  assert.deepEqual(
    severity.differences.map((d) => d.kind),
    ['severity'],
    'a warning that became an error (or the reverse) changes what the ratchet does',
  );

  const count = compareFindings(
    [f('no-shadow', 3, 1), f('no-shadow', 8, 1)],
    [f('no-shadow', 3, 1)],
  );
  assert.equal(
    count.differences.length,
    1,
    'a missing second occurrence is a difference, not a move',
  );
});

test('the allow-list needs a reason for every entry and only explains what it names', () => {
  for (const entry of readAllowlist()) {
    assert.ok(entry.reason.trim().length > 20, `${entry.rule}: the reason must say why`);
    assert.ok(
      ['eslint-only', 'oxlint-only', 'severity', 'oxlint-miss', 'eslint-miss'].includes(entry.kind),
      entry.kind,
    );
  }
  const entries = [
    {
      rule: 'no-shadow',
      kind: 'oxlint-only',
      workspace: 'a',
      file: 'apps/a/src/*',
      reason: 'x'.repeat(30),
    },
  ];
  const hit = { rule: 'no-shadow', kind: 'oxlint-only', workspace: 'a', file: 'apps/a/src/x.ts' };
  assert.equal(applyAllowlist([hit], entries, 'diff').explained, 1);
  for (const miss of [
    { ...hit, rule: 'eqeqeq' },
    { ...hit, kind: 'eslint-only' },
    { ...hit, workspace: 'b' },
    { ...hit, file: 'apps/b/src/x.ts' },
  ]) {
    assert.equal(applyAllowlist([miss], entries, 'diff').unexplained.length, 1);
  }
});

test('the violation corpus is invisible to every other tool: only .fixture files, each with a header', () => {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
    );
  const files = walk(repoPath('tools', 'lint', '__fixtures__'));
  assert.ok(files.length > 100);
  for (const file of files) {
    assert.match(
      file,
      /\.(?:fixture|json)$/u,
      `${file} would be picked up by lint, tests or typecheck`,
    );
  }
  for (const fixture of loadFixtures().filter((f) => !f.code.startsWith('// corpus-helper'))) {
    assert.ok(
      fixture.expects.length > 0,
      `${fixture.family}/${fixture.path} names no rule on its first line`,
    );
  }
  for (const [rule, reason] of Object.entries(readUntriggerable())) {
    assert.ok(reason.trim().length > 20, `${rule}: say why no linter can trigger it`);
  }
});

test('size-limit fixtures expand from a short repeat marker', () => {
  assert.equal(
    expandRepeats('a\n// corpus-repeat 3\nx;\n// corpus-end\nb\n'),
    'a\nx;\nx;\nx;\nb\n',
  );
});

test('every rule an ESLint config turns on has a fixture, or a written reason it cannot have one', async () => {
  const { problems, units } = await checkCoverage();
  assert.ok(units > 150);
  assert.deepEqual(problems, []);
});

test('staged files are linted per workspace, with a config each, and never silently skipped', () => {
  assert.deepEqual(
    groupByWorkspace([
      'apps/claw-chat-service/src/a.ts',
      'apps/claw-chat-service/src/b.ts',
      'packages/shared-types/src/c.ts',
      'tools/x.ts',
    ]),
    [
      { dir: 'apps/claw-chat-service', files: ['src/a.ts', 'src/b.ts'] },
      { dir: 'packages/shared-types', files: ['src/c.ts'] },
      { dir: '.', files: ['tools/x.ts'] },
    ],
  );
  const args = oxlintArgs({ fix: true, maxWarnings: 0, config: 'c.ts', files: ['src/a.ts'] });
  assert.ok(args.includes('--fix'));
  assert.ok(args.includes('--max-warnings=0'));
  assert.ok(args.includes('--no-error-on-unmatched-pattern'), 'an all-ignored chunk must not fail');
  assert.equal(args.at(-1), 'src/a.ts');
});

test('the ratchet and the hooks lint through Oxlint, and the baseline file is untouched in shape', () => {
  const ratchet = readFileSync(repoPath('tools', 'lint', 'ratchet.mjs'), 'utf8');
  assert.match(ratchet, /runOxlintSync/u);
  assert.doesNotMatch(ratchet, /eslint\.js/u, 'the ratchet no longer starts ESLint');
  const staged = readFileSync(repoPath('.lintstagedrc.cjs'), 'utf8');
  assert.match(staged, /tools\/lint\/lint-files\.mjs|lint-files\.mjs/u);
  assert.match(staged, /--max-warnings 0/u);
  const baseline = JSON.parse(
    readFileSync(repoPath('tools', 'lint', 'warnings-baseline.json'), 'utf8'),
  );
  assert.deepEqual(Object.keys(baseline), ['warnings']);
});

test('the ratchet sets aside only the reviewed Oxlint-only warnings, and never more than reviewed', () => {
  const rule = '@typescript-eslint/prefer-optional-chain';
  const known = engineDifferences([
    { kind: 'oxlint-only', file: 'a.ts', rule },
    { kind: 'eslint-only', file: 'b.ts', rule },
  ]);
  assert.deepEqual(known, { 'a.ts': { [rule]: 1 } });
  assert.deepEqual(withoutEngineDifferences({ 'a.ts': { [rule]: 1 } }, known), {});
  // One more than reviewed, another rule, or another file still counts.
  assert.deepEqual(
    withoutEngineDifferences({ 'a.ts': { [rule]: 2, eqeqeq: 1 }, 'b.ts': { [rule]: 1 } }, known),
    { 'a.ts': { [rule]: 1, eqeqeq: 1 }, 'b.ts': { [rule]: 1 } },
  );
});
