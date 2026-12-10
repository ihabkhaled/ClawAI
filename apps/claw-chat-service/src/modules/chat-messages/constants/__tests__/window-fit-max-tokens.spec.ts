import {
  computeDefaultMaxTokensForProvider,
  computeWindowFitMaxTokens,
  OUTPUT_BOUNDS_HOSTED_DEFAULT_MAX_OUTPUT_TOKENS,
  OUTPUT_BOUNDS_MIN_OUTPUT_TOKENS,
} from '../output-token-bounds.constants';

describe('computeWindowFitMaxTokens', () => {
  it('shrinks the hosted default to fit gpt-4 (8192 window, 433 prompt tokens)', () => {
    expect(
      computeWindowFitMaxTokens(8192, 433, OUTPUT_BOUNDS_HOSTED_DEFAULT_MAX_OUTPUT_TOKENS),
    ).toBe(8192 - 433 - 256);
  });

  it('does nothing when the window is unknown', () => {
    expect(computeWindowFitMaxTokens(undefined, 433, 16_384)).toBeUndefined();
  });

  it('does nothing when the request already fits', () => {
    expect(computeWindowFitMaxTokens(128_000, 433, 16_384)).toBeUndefined();
  });

  it('never goes below the output floor', () => {
    expect(computeWindowFitMaxTokens(8192, 8000, 16_384)).toBe(OUTPUT_BOUNDS_MIN_OUTPUT_TOKENS);
  });
});

describe('computeDefaultMaxTokensForProvider', () => {
  // Production 2026-12-10: a 61k-token chat on a 1M-token Gemini model was capped at 512 output
  // tokens, thinking used all of them, and every turn fell back to another model.
  it.each(['GEMINI', 'OPENAI', 'ANTHROPIC', 'OLLAMA'])(
    '%s keeps the hosted default on a long prompt',
    (provider) => {
      expect(computeDefaultMaxTokensForProvider(provider, 61_000)).toBe(
        OUTPUT_BOUNDS_HOSTED_DEFAULT_MAX_OUTPUT_TOKENS,
      );
    },
  );

  it('still bounds a local runtime by its resident context', () => {
    expect(computeDefaultMaxTokensForProvider('local-ollama', 1_000)).toBe(4_096 - 1_000 - 256);
    expect(computeDefaultMaxTokensForProvider('LLAMACPP', 61_000)).toBe(
      OUTPUT_BOUNDS_MIN_OUTPUT_TOKENS,
    );
  });
});
