import {
  backendConfig,
  banInlineEnum,
  banInlineInterface,
  banInlineTypeAlias,
  banStringLiteralUnion,
  banThrowInController,
  banThrowInRepository,
  banTry,
  logicFileRestrictions,
  sizeLimits,
} from '../../tools/lint/oxlint/backend.config.mjs';

// Money-specific bans. Floating-point arithmetic and Math.round are how a billing bug enters a
// codebase: 0.1 + 0.2 !== 0.3, and Math.round(-0.5) is 0 while Math.round(0.5) is 1, so a credit and the
// charge it offsets round asymmetrically. Every amount in this service is an integer minor unit, and
// rounding goes through roundHalfUpDivide from @claw/shared-utilities.
const banFloatMath = {
  selector: 'CallExpression[callee.object.name="Math"][callee.property.name=/^(round|fround)$/]',
  message:
    'Use roundHalfUpDivide from @claw/shared-utilities — Math.round is asymmetric about zero.',
};
const banParseFloat = {
  selector:
    'CallExpression[callee.name="parseFloat"], MemberExpression[object.name="Number"][property.name="parseFloat"]',
  message: 'Never parse money as a float. Use parseMajorToMinor from @claw/shared-utilities.',
};
const moneyRestrictions = [banFloatMath, banParseFloat];

const syntax = (...selectors) => ['error', ...selectors.flat()];

export default backendConfig({
  // Unlike the other services, a weak random-bytes source is an error here.
  overrides: [
    {
      files: ['src/**/*.ts', 'test/**/*.ts'],
      rules: { 'security/detect-pseudoRandomBytes': 'error' },
    },
    {
      files: ['src/**/*.service.ts'],
      rules: {
        'claw/no-restricted-syntax': syntax(logicFileRestrictions, moneyRestrictions),
        ...sizeLimits(50, 10),
      },
    },
    {
      files: ['src/**/*.controller.ts'],
      rules: {
        'claw/no-restricted-syntax': syntax(
          logicFileRestrictions,
          moneyRestrictions,
          banTry,
          banThrowInController,
        ),
      },
    },
    {
      files: ['src/**/*.repository.ts'],
      rules: {
        'claw/no-restricted-syntax': syntax(
          logicFileRestrictions,
          moneyRestrictions,
          banThrowInRepository,
        ),
      },
    },
    {
      files: [
        'src/**/*.module.ts',
        'src/**/*.guard.ts',
        'src/**/*.interceptor.ts',
        'src/**/*.filter.ts',
        'src/**/*.pipe.ts',
      ],
      rules: { 'claw/no-restricted-syntax': syntax(logicFileRestrictions) },
    },
    {
      files: ['src/**/*.adapter.ts', 'src/**/*.manager.ts'],
      rules: {
        'claw/no-restricted-syntax': syntax(logicFileRestrictions, moneyRestrictions),
        ...sizeLimits(80, 15),
      },
    },
    {
      files: ['src/**/*.utility.ts'],
      rules: {
        'claw/no-restricted-syntax': syntax(
          banInlineInterface,
          banInlineTypeAlias,
          banInlineEnum,
          banStringLiteralUnion,
        ),
      },
    },
  ],
  layers: false,
  // In a test, an explicit `undefined` argument IS the case under test: `--fix` would rewrite
  // `isPresent(undefined)` to `isPresent()` and change what the test asserts.
  testExtra: {
    'claw/no-useless-undefined': 'off',
    'security/detect-non-literal-regexp': 'off',
    'security/detect-unsafe-regex': 'off',
  },
});
