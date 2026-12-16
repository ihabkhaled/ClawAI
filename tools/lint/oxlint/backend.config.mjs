// Shared Oxlint configuration for every backend workspace (23 apps and 8 packages).
//
// It replaces the per-workspace eslint.config.mjs files. Each workspace has a thin
// `oxlint.config.ts` that calls `backendConfig(...)` and states only what is special about it.
//
// Rule ids: Oxlint names ESLint's `@typescript-eslint/x` `typescript/x` and `import-x/x` `import/x`.
// What Oxlint has no native rule for comes from `claw-plugin.mjs` (the real upstream ESLint rules):
//   no-restricted-syntax, unicorn/no-for-each, import-x/no-useless-path-segments.
// The security rules run from eslint-plugin-security itself, as a JS plugin.
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export const SECURITY_PLUGIN = require.resolve('eslint-plugin-security');
export const CLAW_PLUGIN = path.join(import.meta.dirname, 'claw-plugin.mjs');

// ── no-restricted-syntax selectors ─────────────────────────────────────────────────────────────
export const banInlineInterface = {
  selector: 'TSInterfaceDeclaration',
  message: 'Extract interfaces to a dedicated types/ or interfaces/ file.',
};
export const banInlineTypeAlias = {
  selector: 'TSTypeAliasDeclaration',
  message: 'Extract type aliases to a dedicated types/ file.',
};
export const banInlineEnum = {
  selector: 'TSEnumDeclaration',
  message: 'Extract enums to common/enums/ directory.',
};
export const banTopLevelConst = {
  selector:
    'Program > VariableDeclaration[kind="const"] > VariableDeclarator[init.type!="NewExpression"]',
  message: 'Extract top-level constants to a dedicated constants/ file.',
};
export const banExportedTopLevelConst = {
  selector:
    'Program > ExportNamedDeclaration > VariableDeclaration[kind="const"] > VariableDeclarator[init.type!="NewExpression"][init.type!="ArrowFunctionExpression"]',
  message: 'Extract exported constants to a dedicated constants/ file.',
};
export const banFunctionDeclaration = {
  selector: 'FunctionDeclaration',
  message: 'Extract standalone functions to a dedicated utilities/ file.',
};
export const banStringLiteralUnion = {
  selector: 'TSUnionType > TSLiteralType > Literal[value=/^[a-zA-Z]/]',
  message: 'Use an enum from common/enums/ instead of string literal unions.',
};
export const banAsUnknownAsCast = {
  selector: 'TSAsExpression > TSAsExpression > TSUnknownKeyword',
  message:
    'Do not use `as unknown as X` to bypass type checking. Define a proper type or refactor the code.',
};
export const banConsoleCall = {
  selector:
    'CallExpression[callee.object.name="console"][callee.property.name=/^(log|debug|info|trace)$/]',
  message:
    'Use NestJS Logger (private readonly logger = new Logger(...)) instead of console.* calls. Logs are shipped to MongoDB via the Pino transport.',
};
export const banLetAtModuleScope = {
  selector: 'Program > VariableDeclaration[kind="let"]',
  message:
    'Module-scoped `let` is forbidden. Use `const` for immutable values or move state inside a class/function.',
};
export const banTry = {
  selector: 'TryStatement',
  message: 'Controllers must not use try/catch. Let exception filters handle errors.',
};
export const banThrowInController = {
  selector: 'ThrowStatement',
  message: 'Controllers must not throw. Delegate to services.',
};
export const banThrowInRepository = {
  selector: 'ThrowStatement',
  message: 'Repositories must not throw business exceptions. Return data and let services decide.',
};
// Logger instances are the one allowed top-level constant in a utility file.
export const banUtilityTopLevelConst = {
  selector:
    'Program > VariableDeclaration[kind="const"] > VariableDeclarator[init.type!="NewExpression"]',
  message:
    'Extract top-level constants to a dedicated constants/ file. Logger instances (new Logger) are allowed.',
};
export const banUtilityExportedConst = {
  selector:
    'Program > ExportNamedDeclaration > VariableDeclaration[kind="const"] > VariableDeclarator[init.type!="NewExpression"]',
  message:
    'Extract exported constants to a dedicated constants/ file. Logger instances are allowed.',
};

export const logicFileRestrictions = [
  banInlineInterface,
  banInlineTypeAlias,
  banInlineEnum,
  banTopLevelConst,
  banExportedTopLevelConst,
  banFunctionDeclaration,
  banStringLiteralUnion,
];
// The repository root config (packages) also forbids three more patterns.
export const rootLogicFileRestrictions = [
  ...logicFileRestrictions,
  banAsUnknownAsCast,
  banConsoleCall,
  banLetAtModuleScope,
];
export const utilityRestrictions = [
  banInlineInterface,
  banInlineTypeAlias,
  banInlineEnum,
  banUtilityTopLevelConst,
  banUtilityExportedConst,
];

// ── Rules for every TypeScript file ────────────────────────────────────────────────────────────
// ESLint recommended + typescript-eslint strict, as they resolve for .ts files (typescript-eslint
// turns off no-undef, no-redeclare, the core no-unused-vars and friends there).
export const baseRules = {
  'for-direction': 'error',
  'no-async-promise-executor': 'error',
  'no-case-declarations': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': 'error',
  'no-constant-binary-expression': 'error',
  'no-constant-condition': 'error',
  'no-control-regex': 'error',
  'no-debugger': 'error',
  'no-delete-var': 'error',
  'no-dupe-else-if': 'error',
  'no-duplicate-case': 'error',
  'no-empty': 'error',
  'no-empty-character-class': 'error',
  'no-empty-pattern': 'error',
  'no-empty-static-block': 'error',
  'no-ex-assign': 'error',
  'no-extra-boolean-cast': 'error',
  'no-fallthrough': 'error',
  'no-global-assign': 'error',
  'no-invalid-regexp': 'error',
  'no-irregular-whitespace': 'error',
  'no-loss-of-precision': 'error',
  'no-misleading-character-class': 'error',
  'no-nonoctal-decimal-escape': 'error',
  'no-prototype-builtins': 'error',
  'no-regex-spaces': 'error',
  'no-self-assign': 'error',
  'no-shadow-restricted-names': 'error',
  'no-sparse-arrays': 'error',
  'no-unexpected-multiline': 'error',
  'no-unsafe-finally': 'error',
  'claw/no-unsafe-optional-chaining': 'error',
  'no-unused-labels': 'error',
  'claw/no-unused-private-class-members': 'error',
  'no-useless-backreference': 'error',
  'no-useless-catch': 'error',
  'no-useless-escape': 'error',
  'require-yield': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-var': 'error',
  'prefer-const': 'error',
  'prefer-rest-params': 'error',
  'prefer-spread': 'error',
  // typescript-eslint strict
  'no-array-constructor': 'error',
  'no-unused-expressions': 'error',
  'no-useless-constructor': 'error',
  'typescript/ban-ts-comment': ['error', { minimumDescriptionLength: 10 }],
  'typescript/no-duplicate-enum-values': 'error',
  'typescript/no-dynamic-delete': 'error',
  'typescript/no-empty-object-type': 'error',
  'typescript/no-explicit-any': 'error',
  'typescript/no-extra-non-null-assertion': 'error',
  'typescript/no-extraneous-class': 'error',
  'typescript/no-invalid-void-type': 'error',
  'typescript/no-misused-new': 'error',
  'typescript/no-namespace': 'error',
  'typescript/no-non-null-asserted-nullish-coalescing': 'error',
  'typescript/no-non-null-asserted-optional-chain': 'error',
  'typescript/no-non-null-assertion': 'error',
  'typescript/no-require-imports': 'error',
  'typescript/no-this-alias': 'error',
  'typescript/no-unnecessary-type-constraint': 'error',
  'typescript/no-unsafe-declaration-merging': 'error',
  'typescript/no-unsafe-function-type': 'error',
  'typescript/no-wrapper-object-types': 'error',
  'typescript/prefer-as-const': 'error',
  'typescript/prefer-literal-enum-member': 'error',
  'typescript/prefer-namespace-keyword': 'error',
  'typescript/triple-slash-reference': 'error',
  'typescript/unified-signatures': 'error',
};

// ── Rules for the workspace's own source (src/ and test/) ──────────────────────────────────────
// Severities that differ between the service configs and the repository root config are passed in.
export const mainRules = ({
  strictUnicorn = false,
  strictSecurity = false,
  maxLines = false,
} = {}) => {
  const unicornLevel = strictUnicorn ? 'error' : 'warn';
  const securityLevel = strictSecurity ? 'error' : 'warn';
  return {
    // typescript-eslint
    'typescript/no-explicit-any': 'error',
    'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'typescript/no-non-null-assertion': 'error',
    'claw/consistent-type-imports': [
      'warn',
      { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
    ],
    'no-shadow': 'warn',
    'default-param-last': 'error',
    'typescript/no-useless-empty-export': 'error',
    'no-loop-func': 'error',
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
    'typescript/no-extraneous-class': 'off',
    // core
    'no-console': ['error', { allow: ['warn', 'error'] }],
    eqeqeq: ['error', 'always'],
    'no-var': 'error',
    'prefer-const': 'error',
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-new-func': 'error',
    'prefer-template': 'error',
    'no-param-reassign': ['error', { props: false }],
    'typescript/return-await': ['error', 'in-try-catch'],
    // security (eslint-plugin-security, JS plugin)
    'security/detect-object-injection': 'warn',
    'security/detect-non-literal-regexp': 'warn',
    'security/detect-possible-timing-attacks': 'warn',
    'security/detect-non-literal-fs-filename': 'warn',
    'security/detect-eval-with-expression': 'error',
    'security/detect-no-csrf-before-method-override': 'error',
    'security/detect-buffer-noassert': 'error',
    'security/detect-child-process': securityLevel,
    'security/detect-disable-mustache-escape': 'error',
    'security/detect-new-buffer': 'error',
    'security/detect-pseudoRandomBytes': securityLevel,
    'security/detect-unsafe-regex': 'warn',
    // unicorn
    'unicorn/prefer-node-protocol': 'error',
    'claw/no-for-each': unicornLevel,
    'claw/no-useless-undefined': 'warn',
    'claw/prefer-ternary': 'warn',
    'unicorn/no-nested-ternary': 'error',
    'unicorn/prefer-string-slice': 'error',
    'unicorn/prefer-array-find': unicornLevel,
    'unicorn/prefer-array-some': 'warn',
    'unicorn/prefer-includes': unicornLevel,
    'unicorn/prefer-number-properties': unicornLevel,
    'unicorn/no-lonely-if': unicornLevel,
    // unicorn/no-array-push-push is not listed: unicorn 80 deprecated it and its `create` returns {}, so
    // the ESLint config never reported anything for it. (Its successor, prefer-single-call, was never on.)
    'unicorn/prefer-spread': unicornLevel,
    // Real unicorn rule: the native one also flags any regex with the g flag, which ESLint does not.
    'claw/prefer-string-replace-all': 'warn',
    'unicorn/prefer-at': unicornLevel,
    // import
    'claw/no-duplicates': ['error', { 'prefer-inline': true }],
    'import/first': 'error',
    'import/newline-after-import': 'error',
    'import/no-mutable-exports': 'error',
    'import/no-self-import': 'error',
    'claw/no-useless-path-segments': 'error',
    'sort-imports': ['warn', { ignoreCase: true, ignoreDeclarationSort: true }],
    ...(maxLines
      ? { 'max-lines': ['warn', { max: 500, skipBlankLines: true, skipComments: true }] }
      : {}),
  };
};

export const sizeLimits = (lines, branches) => ({
  'max-lines-per-function': ['warn', { max: lines, skipBlankLines: true, skipComments: true }],
  complexity: ['warn', branches],
});

// Rules a test file does not need.
export const testRules = {
  'typescript/no-explicit-any': 'off',
  'typescript/no-non-null-assertion': 'off',
  'typescript/no-floating-promises': 'off',
  'typescript/explicit-function-return-type': 'off',
  'no-unused-vars': 'off',
  'claw/no-restricted-syntax': 'off',
  'max-lines-per-function': 'off',
  'security/detect-object-injection': 'off',
  'security/detect-possible-timing-attacks': 'off',
};

const syntax = (...selectors) => ['error', ...selectors.flat()];

// The layered file-name rules the NestJS services share.
export const layerOverrides = ({
  moduleLike = ['module', 'guard', 'interceptor', 'filter', 'pipe', 'adapter'],
  manager = true,
  repository = true,
  restrictions = logicFileRestrictions,
  controllerBans = [banTry, banThrowInController],
  utility = utilityRestrictions,
  base = 'src',
} = {}) => {
  const files = (...suffixes) => suffixes.map((s) => `${base}/**/*.${s}.ts`);
  return [
    {
      files: files('service'),
      rules: { 'claw/no-restricted-syntax': syntax(restrictions), ...sizeLimits(50, 10) },
    },
    {
      files: files('controller'),
      rules: { 'claw/no-restricted-syntax': syntax(restrictions, controllerBans) },
    },
    ...(repository
      ? [
          {
            files: files('repository'),
            rules: { 'claw/no-restricted-syntax': syntax(restrictions, banThrowInRepository) },
          },
        ]
      : []),
    { files: files(...moduleLike), rules: { 'claw/no-restricted-syntax': syntax(restrictions) } },
    ...(manager
      ? [
          {
            files: files('manager'),
            rules: { 'claw/no-restricted-syntax': syntax(restrictions), ...sizeLimits(80, 15) },
          },
        ]
      : []),
    ...(utility
      ? [
          {
            files: files('utility', 'utilities'),
            rules: { 'claw/no-restricted-syntax': syntax(utility) },
          },
        ]
      : []),
  ];
};

const MAIN_FILES = ['src/**/*.ts', 'test/**/*.ts'];
export const TEST_FILES = ['**/*.spec.ts', '**/*.e2e-spec.ts', 'test/**/*.ts'];

/**
 * Builds a workspace's Oxlint config.
 * @param {object} o
 * @param {string[]} [o.ignore] extra ignore patterns (gitignore style, relative to the workspace)
 * @param {object} [o.main] options for `mainRules`
 * @param {object} [o.mainRuleSet] the whole rule block for src/ and test/, instead of `mainRules(main)`
 * @param {object} [o.layers] options for `layerOverrides`, or `false` for no layer rules
 * @param {object[]} [o.overrides] more overrides, applied after the layer rules and before the tests block
 * @param {string[]} [o.testFiles] file globs of the tests block
 * @param {object} [o.testExtra] more rules switched off in the tests block
 * @param {object} [o.rules] base rules replaced for this workspace
 */
export const backendConfig = ({
  ignore = [],
  main = {},
  layers = {},
  overrides = [],
  testFiles = TEST_FILES,
  testExtra = {},
  rules = {},
  mainFiles = MAIN_FILES,
  mainRuleSet = mainRules(main),
} = {}) => ({
  plugins: ['typescript', 'unicorn', 'import'],
  jsPlugins: [SECURITY_PLUGIN, CLAW_PLUGIN],
  categories: { correctness: 'off' },
  env: { builtin: true },
  ignorePatterns: [
    '/dist/**',
    '/src/generated/**',
    '/node_modules/**',
    '/coverage/**',
    '/prisma/**',
    '/*.config.*',
    '/*.mjs',
    '/*.cjs',
    '/*.js',
    // Workspace-root tooling configs sit outside every tsconfig include.
    '/vitest*.config.ts',
    '/vitest.setup.ts',
    ...ignore,
  ],
  rules: { ...baseRules, ...rules },
  overrides: [
    { files: mainFiles, rules: mainRuleSet },
    ...(layers === false ? [] : layerOverrides(layers)),
    ...overrides,
    { files: testFiles, rules: { ...testRules, ...testExtra } },
  ],
});

// The 8 shared packages used the repository root ESLint config: stricter unicorn and security
// severities and a 500-line file limit. Its file-name layer rules only covered apps/*, so a package
// has none.
export const packageConfig = ({ testExtra = {}, ...rest } = {}) =>
  backendConfig({
    main: { strictUnicorn: true, strictSecurity: true, maxLines: true },
    layers: false,
    mainFiles: ['src/**/*.ts'],
    testExtra: {
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-unsafe-regex': 'off',
      ...testExtra,
    },
    ...rest,
  });

// The repository root config: what lint-staged applies from the repo root to a file whose workspace has
// no config of its own. It is the old root ESLint config, with its repo-root-relative file globs: the
// layer rules for apps/*, the rest for apps/* and packages/*.
export const rootConfig = () => ({
  // Options are only read from the root config; a workspace run passes --type-aware instead.
  options: { typeAware: true },
  ...backendConfig({
    main: { strictUnicorn: true, strictSecurity: true, maxLines: true },
    mainFiles: ['apps/*/src/**/*.ts', 'packages/*/src/**/*.ts'],
    layers: { base: 'apps/*/src', restrictions: rootLogicFileRestrictions },
    ignore: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/prisma/**',
      '**/src/generated/**',
      '**/vitest*.config.ts',
      '**/vitest.setup.ts',
    ],
    testExtra: {
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
      'security/detect-unsafe-regex': 'off',
    },
  }),
});
