import { backendConfig } from '../../tools/lint/oxlint/backend.config.mjs';

// This service has no NestJS DI container: watchers are plain modules dynamically imported by
// src/main.ts (see README.md). Rules below are the subset of the monorepo's backend baseline that
// still applies to a plain-module service; drop nothing without a reason in a comment.
const banConsoleCall = {
  selector:
    'CallExpression[callee.object.name="console"][callee.property.name=/^(log|debug|info|trace)$/]',
  message: 'Use the shared logger (src/shared/logger.ts) instead of console.* calls.',
};
const banLetAtModuleScope = {
  selector: 'Program > VariableDeclaration[kind="let"]',
  message:
    'Module-scoped `let` is forbidden. Use `const` for immutable values or move state inside a function.',
};

export default backendConfig({
  mainRuleSet: {
    'typescript/no-explicit-any': 'error',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'typescript/no-non-null-assertion': 'error',
    'claw/consistent-type-imports': [
      'warn',
      { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
    ],
    'typescript/explicit-function-return-type': [
      'warn',
      {
        allowExpressions: true,
        allowTypedFunctionExpressions: true,
        allowHigherOrderFunctions: true,
      },
    ],
    'typescript/no-floating-promises': 'error',
    'typescript/no-misused-promises': 'error',
    'typescript/prefer-nullish-coalescing': 'warn',
    'typescript/prefer-optional-chain': 'warn',

    'no-console': ['error', { allow: ['warn', 'error'] }],
    'claw/no-restricted-syntax': ['error', banConsoleCall, banLetAtModuleScope],
    eqeqeq: ['error', 'always'],
    'no-var': 'error',
    'prefer-const': 'error',
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-new-func': 'error',
    'prefer-template': 'error',
    'no-param-reassign': ['error', { props: false }],
    'typescript/return-await': ['error', 'in-try-catch'],

    'security/detect-object-injection': 'warn',
    'security/detect-non-literal-regexp': 'warn',
    'security/detect-possible-timing-attacks': 'warn',
    'security/detect-non-literal-fs-filename': 'warn',
    'security/detect-eval-with-expression': 'error',
    'security/detect-buffer-noassert': 'error',
    'security/detect-child-process': 'warn',
    'security/detect-disable-mustache-escape': 'error',
    'security/detect-new-buffer': 'error',
    'security/detect-pseudoRandomBytes': 'warn',
    'security/detect-unsafe-regex': 'warn',

    'unicorn/prefer-node-protocol': 'error',
    'claw/no-for-each': 'warn',
    'claw/no-useless-undefined': 'warn',
    'unicorn/no-nested-ternary': 'error',
    'unicorn/prefer-array-find': 'warn',
    'unicorn/prefer-array-some': 'warn',
    'unicorn/prefer-includes': 'warn',

    'claw/no-duplicates': ['error', { 'prefer-inline': true }],
    'import/first': 'error',
    'import/newline-after-import': 'error',
    'import/no-mutable-exports': 'error',
    'import/no-self-import': 'error',
    'claw/no-useless-path-segments': 'error',
  },
  mainFiles: ['src/**/*.ts'],
  layers: false,
  // Mocking and assertion patterns need looser rules than production code.
  testFiles: ['**/*.test.ts', '**/*.spec.ts', 'src/**/__tests__/**/*.ts'],
  testExtra: {},
});
