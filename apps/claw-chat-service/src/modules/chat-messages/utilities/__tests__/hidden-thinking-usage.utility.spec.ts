import { withHiddenThinkingBilled } from '../hidden-thinking-usage.utility';

// ADR-357: the user pays for thinking once. Each row is what one provider's usage report parses to.
describe('withHiddenThinkingBilled', () => {
  it('puts Gemini thinking, counted only in the total, into the output and its reasoning part', () => {
    // gemini-3-flash-preview, measured 2026-12-01: 3000 prompt, 20 visible, 6952 total.
    expect(
      withHiddenThinkingBilled({
        provider: 'GEMINI',
        model: 'm',
        outputTokens: 20,
        reasoningTokens: 0,
        unreportedOutputTokens: 3932,
      }),
    ).toEqual({ provider: 'GEMINI', model: 'm', outputTokens: 3952, reasoningTokens: 3932 });
  });

  it('adds the reasoning xAI reports beside the completion', () => {
    // xAI's shape: 32 prompt, 9 completion, 94 reasoning, 135 total.
    expect(
      withHiddenThinkingBilled(
        {
          provider: 'GROK',
          model: 'm',
          outputTokens: 9,
          reasoningTokens: 9,
          unreportedOutputTokens: 94,
        },
        94,
      ),
    ).toEqual({ provider: 'GROK', model: 'm', outputTokens: 103, reasoningTokens: 94 });
  });

  it.each(['OPENROUTER', 'CUSTOM'])('takes the same proof from %s', (provider) => {
    expect(
      withHiddenThinkingBilled({
        provider,
        model: 'm',
        outputTokens: 9,
        reasoningTokens: 94,
        unreportedOutputTokens: 94,
      }),
    ).toEqual({ provider, model: 'm', outputTokens: 103, reasoningTokens: 94 });
  });

  it.each(['OPENAI', 'DEEPSEEK', 'OPENROUTER', 'ANTHROPIC', 'OLLAMA', 'GROK', 'GEMINI'])(
    'never counts %s reasoning twice when it is already inside the output',
    (provider) => {
      const reply = { provider, model: 'm', outputTokens: 103, reasoningTokens: 94 };
      expect(withHiddenThinkingBilled(reply)).toBe(reply);
    },
  );

  it('does not bill a gap nothing proves to be thinking', () => {
    const reply = {
      provider: 'OPENROUTER',
      model: 'm',
      outputTokens: 20,
      reasoningTokens: 5,
      unreportedOutputTokens: 40,
    };
    expect(withHiddenThinkingBilled(reply)).toBe(reply);
  });

  it('reads a reply with no output count as thinking only', () => {
    expect(
      withHiddenThinkingBilled({ provider: 'GEMINI', model: 'm', unreportedOutputTokens: 7 }),
    ).toMatchObject({ outputTokens: 7, reasoningTokens: 7 });
  });

  it.each([
    ['CUSTOM_OPENAI_COMPATIBLE', 'gemini-3-flash-preview'],
    ['VERCEL_AI_GATEWAY', 'google/gemini-3-flash'],
  ])('reads Gemini thinking relayed raw by %s', (provider, model) => {
    expect(
      withHiddenThinkingBilled({ provider, model, outputTokens: 20, unreportedOutputTokens: 40 }),
    ).toEqual({ provider, model, outputTokens: 60, reasoningTokens: 40 });
  });

  it('leaves a gateway gap alone when the Gemini reply already states its reasoning', () => {
    const reply = {
      provider: 'OPENROUTER',
      model: 'google/gemini-3-flash',
      outputTokens: 60,
      reasoningTokens: 40,
      unreportedOutputTokens: 7,
    };
    expect(withHiddenThinkingBilled(reply)).toBe(reply);
  });

  describe('Perplexity deep research, whose total leaves thinking out', () => {
    // docs.perplexity.ai sample: 19 prompt, 498 completion, 517 total, 95,305 reasoning.
    const reply = { provider: 'PERPLEXITY', model: 'sonar-deep-research', outputTokens: 498 };

    it('bills the thinking once', () => {
      expect(withHiddenThinkingBilled({ ...reply, reasoningTokens: 498 }, 95_305)).toEqual({
        ...reply,
        outputTokens: 95_803,
        reasoningTokens: 95_305,
      });
    });

    it.each([
      ['the completion may already hold it', reply, 400],
      ['it is another Perplexity model', { ...reply, model: 'sonar-reasoning-pro' }, 95_305],
      [
        'it is another provider, whose counts may differ by rounding',
        { ...reply, provider: 'OPENROUTER' },
        505,
      ],
    ])('adds nothing when %s', (_why, given, stated) => {
      expect(withHiddenThinkingBilled(given, stated)).toBe(given);
    });
  });
});
