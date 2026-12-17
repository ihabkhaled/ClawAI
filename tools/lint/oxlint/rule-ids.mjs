// One place that says how an Oxlint diagnostic code maps to the upstream rule id the repo uses everywhere
// (the warnings baseline, the fixtures, the disable comments and the docs): the id the rule's own package gives it.
//
// Oxlint prints a code as `scope(rule)`, for example `eslint(no-console)`,
// `typescript-eslint(no-explicit-any)` or `claw(no-restricted-syntax)`. The scope names the
// plugin; this file turns the pair back into `prefix/rule`.

/** Oxlint scope -> upstream rule prefix. Core rules have no prefix. */
const SCOPE_PREFIX = {
  eslint: '',
  typescript: '@typescript-eslint/',
  'typescript-eslint': '@typescript-eslint/',
  '@typescript-eslint': '@typescript-eslint/',
  unicorn: 'unicorn/',
  'eslint-plugin-unicorn': 'unicorn/',
  // The repo's configs use eslint-plugin-import-x, so Oxlint's `import` plugin maps to it.
  import: 'import-x/',
  'eslint-plugin-import': 'import-x/',
  'import-x': 'import-x/',
  react: 'react/',
  'eslint-plugin-react': 'react/',
  'react-hooks': 'react-hooks/',
  'eslint-plugin-react-hooks': 'react-hooks/',
  'jsx-a11y': 'jsx-a11y/',
  jsx_a11y: 'jsx-a11y/',
  'eslint-plugin-jsx-a11y': 'jsx-a11y/',
  nextjs: '@next/next/',
  oxc: 'oxc/',
  security: 'security/',
  'eslint-plugin-security': 'security/',
};

/**
 * Rules of the `claw` JS plugin (tools/lint/oxlint/claw-plugin.mjs) are the upstream rules
 * loaded as they are, under a stable Oxlint name. Each maps back to the upstream id it stands for.
 * lint-rule-fixtures.test.mjs fails when the plugin gains a rule this table does not know.
 */
const CLAW_RULE_IDS = {
  'no-restricted-syntax': 'no-restricted-syntax',
  'no-unsafe-optional-chaining': 'no-unsafe-optional-chaining',
  'no-unused-private-class-members': 'no-unused-private-class-members',
  'no-duplicates': 'import-x/no-duplicates',
  'consistent-type-imports': '@typescript-eslint/consistent-type-imports',
  'no-useless-path-segments': 'import-x/no-useless-path-segments',
  'import-order': 'import-x/order',
  'architecture-no-cross-service-internal-imports':
    'architecture/no-cross-service-internal-imports',
  'architecture-controller-no-logic': 'architecture/controller-no-logic',
  'architecture-repository-no-throw': 'architecture/repository-no-throw',
  'architecture-no-process-env-outside-config': 'architecture/no-process-env-outside-config',
  ...Object.fromEntries(
    [
      'no-for-each',
      'prefer-ternary',
      'no-useless-undefined',
      'no-nested-ternary',
      'no-lonely-if',
      'prefer-array-find',
      'prefer-array-some',
      'prefer-at',
      'prefer-includes',
      'prefer-number-properties',
      'prefer-spread',
      'prefer-string-replace-all',
      'prefer-string-slice',
      'prefer-node-protocol',
    ].map((name) => [name, `unicorn/${name}`]),
  ),
};

/**
 * Oxlint has one implementation of these, printed with the core name, that understands TypeScript.
 * Upstream that is the typescript-eslint rule, so a finding `eslint(no-shadow)` is `@typescript-eslint/no-shadow`.
 */
const CORE_NAME_IS_TS_EXTENSION = new Set([
  'default-param-last',
  'no-array-constructor',
  'no-loop-func',
  'no-shadow',
  'no-unused-expressions',
  'no-unused-vars',
  'no-useless-constructor',
]);

/** Rules of the `frontend` JS plugin (apps/claw-frontend/oxlint-frontend-plugin.mjs), same idea as `claw`. */
const FRONTEND_RULE_IDS = {
  'react-prop-types': 'react/prop-types',
  'react-no-deprecated': 'react/no-deprecated',
  'no-return-await': 'no-return-await',
  'filename-case': 'unicorn/filename-case',
  'no-for-each': 'unicorn/no-for-each',
  'import-order': 'import-x/order',
  'no-useless-path-segments': 'import-x/no-useless-path-segments',
  'jsx-no-constructed-context-values': 'react/jsx-no-constructed-context-values',
  'role-has-required-aria-props': 'jsx-a11y/role-has-required-aria-props',
};

const JS_PLUGIN_RULES = { claw: CLAW_RULE_IDS, frontend: FRONTEND_RULE_IDS };

const CODE_PATTERN = /^(?<scope>[^()]+)\((?<rule>[^()]+)\)$/u;

/** Split `scope(rule)`. A code without a scope (a parse error, for instance) has `scope: null`. */
export function parseOxlintCode(code) {
  const match = CODE_PATTERN.exec(code ?? '');
  if (!match) return { scope: null, rule: code ?? null };
  return { scope: match.groups.scope, rule: match.groups.rule };
}

/** The upstream rule id an Oxlint diagnostic code stands for; `(parse)` when it has no rule. */
export function ruleIdOf(code) {
  const { scope, rule } = parseOxlintCode(code);
  if (scope === null) return rule ? `(oxlint:${rule})` : '(parse)';
  if (JS_PLUGIN_RULES[scope]) return JS_PLUGIN_RULES[scope][rule] ?? `${scope}/${rule}`;
  if (scope === 'eslint' && CORE_NAME_IS_TS_EXTENSION.has(rule))
    return `@typescript-eslint/${rule}`;
  const prefix = SCOPE_PREFIX[scope];
  // A JS plugin that is not listed keeps its own name: `plugin/rule`.
  return prefix === undefined ? `${scope}/${rule}` : `${prefix}${rule}`;
}
