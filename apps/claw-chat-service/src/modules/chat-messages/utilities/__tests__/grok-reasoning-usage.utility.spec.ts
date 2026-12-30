import { extractOpenAiCompatibleUsage } from '@claw/shared-utilities';

import {
  grokOutsideReasoningTokens,
  withGrokReasoningInCompletion,
} from '../grok-reasoning-usage.utility';

const outsideReply = {
  usage: {
    prompt_tokens: 32,
    completion_tokens: 9,
    total_tokens: 135,
    completion_tokens_details: { reasoning_tokens: 94 },
  },
};

describe('grok reasoning usage', () => {
  it('counts reasoning reported beside completion, and keeps it as the reasoning part', () => {
    const usage = extractOpenAiCompatibleUsage(withGrokReasoningInCompletion('GROK', outsideReply));
    expect(usage.completionTokens).toBe(103);
    expect(usage.reasoningTokens).toBe(94);
  });

  it('leaves a reply whose reasoning is already inside completion', () => {
    const inside = { usage: { ...outsideReply.usage, completion_tokens: 103 } };
    expect(withGrokReasoningInCompletion('GROK', inside)).toBe(inside);
  });

  it.each(['OPENAI', 'GEMINI', 'DEEPSEEK'])('never changes a %s reply', (provider) => {
    expect(withGrokReasoningInCompletion(provider, outsideReply)).toBe(outsideReply);
  });

  it('answers 0 when a count is missing', () => {
    expect(grokOutsideReasoningTokens('GROK', { completionTokens: 9, reasoningTokens: 94 })).toBe(
      0,
    );
  });
});
