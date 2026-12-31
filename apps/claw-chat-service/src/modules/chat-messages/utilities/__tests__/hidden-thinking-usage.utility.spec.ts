import { withHiddenThinkingBilled } from '../hidden-thinking-usage.utility';

// ADR-357: the user pays for thinking once. Each row is what one provider's usage report parses to.
describe('withHiddenThinkingBilled', () => {
  it('puts Gemini thinking, counted only in the total, into the output and its reasoning part', () => {
    // gemini-3-flash-preview, measured 2026-12-01: 3000 prompt, 20 visible, 6952 total.
    expect(
      withHiddenThinkingBilled({
        provider: 'GEMINI',
        outputTokens: 20,
        reasoningTokens: 0,
        unreportedOutputTokens: 3932,
      }),
    ).toEqual({ provider: 'GEMINI', outputTokens: 3952, reasoningTokens: 3932 });
  });

  it('adds the reasoning xAI reports beside the completion', () => {
    // xAI's shape: 32 prompt, 9 completion, 94 reasoning, 135 total.
    expect(
      withHiddenThinkingBilled(
        { provider: 'GROK', outputTokens: 9, reasoningTokens: 9, unreportedOutputTokens: 94 },
        94,
      ),
    ).toEqual({ provider: 'GROK', outputTokens: 103, reasoningTokens: 94 });
  });

  it.each(['OPENROUTER', 'CUSTOM'])('takes the same proof from %s', (provider) => {
    expect(
      withHiddenThinkingBilled({
        provider,
        outputTokens: 9,
        reasoningTokens: 94,
        unreportedOutputTokens: 94,
      }),
    ).toEqual({ provider, outputTokens: 103, reasoningTokens: 94 });
  });

  it.each(['OPENAI', 'DEEPSEEK', 'OPENROUTER', 'ANTHROPIC', 'OLLAMA', 'GROK', 'GEMINI'])(
    'never counts %s reasoning twice when it is already inside the output',
    (provider) => {
      const reply = { provider, outputTokens: 103, reasoningTokens: 94 };
      expect(withHiddenThinkingBilled(reply)).toBe(reply);
    },
  );

  it('does not bill a gap nothing proves to be thinking', () => {
    const reply = {
      provider: 'OPENROUTER',
      outputTokens: 20,
      reasoningTokens: 5,
      unreportedOutputTokens: 40,
    };
    expect(withHiddenThinkingBilled(reply)).toBe(reply);
  });

  it('reads a reply with no output count as thinking only', () => {
    expect(
      withHiddenThinkingBilled({ provider: 'GEMINI', unreportedOutputTokens: 7 }),
    ).toMatchObject({ outputTokens: 7, reasoningTokens: 7 });
  });
});
