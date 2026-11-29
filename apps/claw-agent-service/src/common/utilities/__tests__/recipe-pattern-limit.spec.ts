import { MAX_POLICY_INPUT_LENGTH } from '../../constants/policy-regex.constants';
import {
  evaluateRecipeExpression,
  RecipeExpressionRefusedError,
} from '../recipe-expression.utility';
import { elapsedMs } from './text-samples.helper';

function context(
  output: string,
  pattern = 'ERROR',
): Parameters<typeof evaluateRecipeExpression>[1] {
  return { params: { pattern }, steps: { s1: { output: { stdout: output } } } };
}

const tooLong = `${'x'.repeat(MAX_POLICY_INPUT_LENGTH)}ERROR`;

function refusalOf(
  source: string,
  values: Parameters<typeof evaluateRecipeExpression>[1],
): unknown {
  try {
    return evaluateRecipeExpression(source, values);
  } catch (error) {
    return error instanceof RecipeExpressionRefusedError ? error.code : error;
  }
}

describe('recipe ~= refuses what it cannot check safely', () => {
  it('runs on text of exactly the limit', () => {
    const atLimit = `${'x'.repeat(MAX_POLICY_INPUT_LENGTH - 5)}ERROR`;
    expect(evaluateRecipeExpression("$steps.s1.output.stdout ~= 'ERROR'", context(atLimit))).toBe(
      true,
    );
  });

  it.each([
    "$steps.s1.output.stdout ~= 'ERROR'",
    "!($steps.s1.output.stdout ~= 'ERROR')",
    "false && $steps.s1.output.stdout ~= 'ERROR'",
    "true || $steps.s1.output.stdout ~= 'ERROR'",
  ])('refuses longer text in %s instead of answering true or false', (source) => {
    expect(refusalOf(source, context(tooLong))).toBe('RECIPE_PATTERN_INPUT_TOO_LONG');
  });

  it('leaves a long value alone where no pattern runs', () => {
    expect(evaluateRecipeExpression("$steps.s1.output.stdout == 'a'", context(tooLong))).toBe(
      false,
    );
    expect(evaluateRecipeExpression("$steps.s1.output.stdout != ''", context(tooLong))).toBe(true);
  });

  it.each([
    ['nested quantifiers', '(a+)+$'],
    ['more than 256 characters', 'a'.repeat(257)],
  ])('refuses a pattern with %s, also when it comes from a parameter', (_name, pattern) => {
    expect(refusalOf(`'aaaa' ~= '${pattern}'`, context(''))).toBe('RECIPE_PATTERN_REFUSED');
    expect(refusalOf("'aaaa' ~= $params.pattern", context('', pattern))).toBe(
      'RECIPE_PATTERN_REFUSED',
    );
  });

  it('keeps the old answer for a pattern that does not parse', () => {
    expect(() => evaluateRecipeExpression("'a' ~= '('", context(''))).toThrow(
      'Invalid regex on right side of ~=',
    );
  });

  // The quadratic shape at the limit, which is what the limit is chosen to bound.
  it('answers a quadratic pattern on text at the limit in under 250 ms', () => {
    const values = context('a'.repeat(MAX_POLICY_INPUT_LENGTH));
    expect(
      elapsedMs(
        (source: string) => evaluateRecipeExpression(source, values),
        "$steps.s1.output.stdout ~= 'a.*b'",
      ),
    ).toBeLessThan(250);
  });
});
