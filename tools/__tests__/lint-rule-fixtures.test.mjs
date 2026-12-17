import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { groupByWorkspace, oxlintArgs } from '../lint/lint-files.mjs';
import { ruleIdOf, parseOxlintCode } from '../lint/oxlint/rule-ids.mjs';
import clawPlugin from '../lint/oxlint/claw-plugin.mjs';
import frontendPlugin from '../../apps/claw-frontend/oxlint-frontend-plugin.mjs';
import {
  checkCoverage,
  expandRepeats,
  isExpected,
  lintSetups,
  loadFixtures,
  mapLimit,
  readUntriggerable,
  runFixtures,
} from '../lint/rule-fixtures.mjs';
import { discoverWorkspaces, readJson, repoPath } from '../lib/repo.mjs';
import { enabledRules, ruleIdOfConfigKey } from '../lint/oxlint/resolve-config.mjs';
import { reviewedWarnings, withoutReviewed } from '../lint/ratchet.mjs';

// Oxlint is the only linter. These tests keep it honest: the last one runs it over a violation of every
// rule we switch on, so a rule that silently stops working fails here.

test('an Oxlint code maps to the upstream rule id the baseline and the fixtures use', () => {
  assert.equal(ruleIdOf('eslint(no-console)'), 'no-console');
  assert.equal(ruleIdOf('typescript(no-explicit-any)'), '@typescript-eslint/no-explicit-any');
  assert.equal(
    ruleIdOf('typescript-eslint(no-explicit-any)'),
    '@typescript-eslint/no-explicit-any',
  );
  assert.equal(ruleIdOf('unicorn(prefer-node-protocol)'), 'unicorn/prefer-node-protocol');
  assert.equal(ruleIdOf('import(first)'), 'import-x/first');
  assert.equal(ruleIdOf('jsx-a11y(alt-text)'), 'jsx-a11y/alt-text');
  assert.equal(ruleIdOf('react(jsx-key)'), 'react/jsx-key');
  assert.equal(ruleIdOf('security(detect-object-injection)'), 'security/detect-object-injection');
  assert.equal(ruleIdOf('claw(no-restricted-syntax)'), 'no-restricted-syntax');
  assert.equal(ruleIdOf('claw(prefer-ternary)'), 'unicorn/prefer-ternary');
  assert.equal(
    ruleIdOf('claw(consistent-type-imports)'),
    '@typescript-eslint/consistent-type-imports',
  );
  assert.equal(ruleIdOf('frontend(react-prop-types)'), 'react/prop-types');
  assert.equal(ruleIdOf(undefined), '(parse)');
  assert.deepEqual(parseOxlintCode('eslint(no-console)'), { scope: 'eslint', rule: 'no-console' });
});

test('the TypeScript-aware Oxlint rules that carry a core name are the typescript-eslint rules', () => {
  for (const name of ['no-shadow', 'no-unused-vars', 'default-param-last', 'no-loop-func']) {
    assert.equal(ruleIdOf(`eslint(${name})`), `@typescript-eslint/${name}`);
  }
  assert.equal(ruleIdOf('eslint(eqeqeq)'), 'eqeqeq', 'other core rules keep their name');
});

test('every rule of the Oxlint JS plugins maps to an upstream id, so no finding keeps a plugin name', () => {
  for (const [scope, plugin] of [
    ['claw', clawPlugin],
    ['frontend', frontendPlugin],
  ]) {
    const names = Object.keys(plugin.rules);
    assert.ok(names.length >= 3);
    for (const name of names) {
      const id = ruleIdOf(`${scope}(${name})`);
      assert.ok(
        !id.startsWith(`${scope}/`),
        `${scope}/${name} has no upstream id in tools/lint/oxlint/rule-ids.mjs`,
      );
    }
  }
});

test('a config key and a diagnostic code give the same rule id', () => {
  assert.equal(
    ruleIdOfConfigKey('typescript/no-explicit-any'),
    '@typescript-eslint/no-explicit-any',
  );
  assert.equal(ruleIdOfConfigKey('no-shadow'), '@typescript-eslint/no-shadow');
  assert.equal(ruleIdOfConfigKey('claw/no-for-each'), 'unicorn/no-for-each');
  assert.equal(ruleIdOfConfigKey('react/rules-of-hooks'), 'react-hooks/rules-of-hooks');
  assert.equal(ruleIdOfConfigKey('eqeqeq'), 'eqeqeq');
});

test('the rules on at a file follow the overrides in order, later ones last', () => {
  const config = {
    rules: { eqeqeq: 'error' },
    overrides: [
      { files: ['src/**/*.ts'], rules: { 'no-console': ['error', { allow: ['warn'] }] } },
      { files: ['**/*.spec.ts'], rules: { 'no-console': 'off' } },
    ],
  };
  assert.deepEqual(
    [...enabledRules(config, 'src/a.ts')],
    [
      ['eqeqeq', []],
      ['no-console', [{ allow: ['warn'] }]],
    ],
  );
  assert.deepEqual([...enabledRules(config, 'src/a.spec.ts').keys()], ['eqeqeq']);
  assert.deepEqual([...enabledRules(config, 'other/a.ts').keys()], ['eqeqeq']);
});

test('a ban is only expected where the config holds that ban', () => {
  const rules = new Map([['no-restricted-syntax', [{ selector: 'X', message: 'No enums here.' }]]]);
  assert.equal(isExpected(rules, { rule: 'no-restricted-syntax', frag: 'enums' }), true);
  assert.equal(isExpected(rules, { rule: 'no-restricted-syntax', frag: 'types' }), false);
  assert.equal(isExpected(rules, { rule: 'eqeqeq', frag: null }), false);
});

test('the violation fixtures are invisible to every other tool: only .fixture files, each with a header', () => {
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
    assert.ok(reason.trim().length > 20, `${rule}: say why nothing can trigger it`);
  }
});

test('size-limit fixtures expand from a short repeat marker', () => {
  assert.equal(
    expandRepeats('a\n// corpus-repeat 3\nx;\n// corpus-end\nb\n'),
    'a\nx;\nx;\nx;\nb\n',
  );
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
  const staged = readFileSync(repoPath('.lintstagedrc.cjs'), 'utf8');
  assert.match(staged, /tools\/lint\/lint-files\.mjs|lint-files\.mjs/u);
  assert.match(staged, /--max-warnings 0/u);
  const baseline = JSON.parse(
    readFileSync(repoPath('tools', 'lint', 'warnings-baseline.json'), 'utf8'),
  );
  assert.deepEqual(Object.keys(baseline), ['warnings']);
});

test('the ratchet sets aside only the reviewed warnings, and never more than reviewed', () => {
  const rule = '@typescript-eslint/prefer-optional-chain';
  const known = reviewedWarnings([{ file: 'a.ts', rule }]);
  assert.deepEqual(known, { 'a.ts': { [rule]: 1 } });
  assert.deepEqual(withoutReviewed({ 'a.ts': { [rule]: 1 } }, known), {});
  // One more than reviewed, another rule, or another file still counts.
  assert.deepEqual(
    withoutReviewed({ 'a.ts': { [rule]: 2, eqeqeq: 1 }, 'b.ts': { [rule]: 1 } }, known),
    { 'a.ts': { [rule]: 1, eqeqeq: 1 }, 'b.ts': { [rule]: 1 } },
  );
  for (const entry of readJson(repoPath('tools', 'lint', 'reviewed-warnings.json')).entries)
    assert.ok(entry.reason.trim().length > 20, `${entry.file}: the reason must say why`);
});

// ESLint was removed on 2026-12-17 (ADR-307). Its packages stay at the root only, as the library the Oxlint
// JS plugins load rules from; a workspace that lists one again is a step back to two linters.
test('no workspace depends on ESLint, and no ESLint config is left', () => {
  const isLintPackage = (name) =>
    /^(?:eslint(?:-.+)?|@eslint\/.+|typescript-eslint|@typescript-eslint\/.+)$/u.test(name);
  for (const { dir, pkg } of discoverWorkspaces()) {
    const listed = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
      isLintPackage,
    );
    assert.deepEqual(listed, [], `${dir} lists an ESLint package`);
    for (const name of ['eslint.config.mjs', 'eslint.config.js', '.eslintrc.json', '.eslintrc.js'])
      assert.equal(existsSync(repoPath(dir, name)), false, `${dir}/${name}`);
    for (const [script, command] of Object.entries(pkg.scripts ?? {}))
      assert.doesNotMatch(command, /\beslint\b/u, `${dir} script ${script}`);
  }
  assert.equal(existsSync(repoPath('eslint.config.mjs')), false);

  const sources = [
    'tools/lint/oxlint/claw-plugin.mjs',
    'tools/lint/oxlint/backend.config.mjs',
    'apps/claw-frontend/oxlint-frontend-plugin.mjs',
    'apps/claw-frontend/oxlint-security-plugin.mjs',
  ].map((file) => readFileSync(repoPath(file), 'utf8').replace(/^\s*\/\/.*$/gmu, ''));
  const root = readJson(repoPath('package.json'));
  for (const name of Object.keys(root.devDependencies).filter(isLintPackage))
    assert.ok(
      sources.some((code) => code.includes(`'${name}'`)),
      `${name} is a root dependency that no Oxlint plugin loads`,
    );
});

test('every rule an Oxlint config switches on has a fixture, and Oxlint flags it', async () => {
  const setups = await lintSetups();
  assert.equal(setups.flatMap((s) => s.names).length, 32);
  const { problems, units } = await checkCoverage(setups);
  assert.ok(units.length > 200);
  assert.deepEqual(problems, []);
  const results = await mapLimit(setups, 4, runFixtures);
  for (const [index, { checked, problems: missed }] of results.entries()) {
    assert.ok(checked > 80, `${setups[index].names[0]}: only ${checked} expectations ran`);
    assert.deepEqual(missed, [], setups[index].names.join(', '));
  }
});
