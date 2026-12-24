import { describe, expect, it } from 'vitest';
import { CRITIC_CLOUD_MODELS } from '../constants/judge-referee.constants';

// Anthropic retired `claude-sonnet-4` (every call 404s), so an automatic critic that landed on it
// always failed. The other automatic critics stay exactly as they were.
describe('the automatic critic list', () => {
  it('never names the retired claude-sonnet-4', () => {
    expect(CRITIC_CLOUD_MODELS.map((entry) => entry.model)).not.toContain('claude-sonnet-4');
    expect(CRITIC_CLOUD_MODELS.some((entry) => entry.provider === 'ANTHROPIC')).toBe(false);
  });

  it('keeps the Gemini and OpenAI critics', () => {
    expect(CRITIC_CLOUD_MODELS).toEqual([
      { provider: 'GEMINI', model: 'gemini-2.5-flash' },
      { provider: 'OPENAI', model: 'gpt-4o-mini' },
    ]);
  });
});
