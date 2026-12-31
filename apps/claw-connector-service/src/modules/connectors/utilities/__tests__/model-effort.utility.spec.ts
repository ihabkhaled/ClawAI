import type { NormalizedModel } from '../../types/connectors.types';
import { syncEffortFields } from '../model-effort.utility';

const model = (modelKey: string, effortValues?: string[]): NormalizedModel =>
  ({ modelKey, capabilities: { effortValues } }) as unknown as NormalizedModel;

describe('syncEffortFields', () => {
  it('takes what the listing reported, including an empty list', () => {
    expect(syncEffortFields(model('gpt-5.5', ['low']), 'OPENAI')).toEqual({
      effortValues: ['low'],
    });
    expect(syncEffortFields(model('gpt-5.5', []), 'OPENAI')).toEqual({ effortValues: [] });
  });

  it('finds a Gemini model under the prefixed key its list uses', () => {
    expect(syncEffortFields(model('models/gemini-3.5-flash-lite'), 'GEMINI')).toEqual({
      effortValues: ['minimal', 'low', 'medium', 'high'],
    });
    expect(syncEffortFields(model('models/gemini-3.5-flash-lite-tts'), 'GEMINI')).toEqual({});
  });

  // A model that does not think unless asked must list `none`, or the lowest level would switch thinking on.
  it.each([
    ['OPENAI', 'gpt-5.1'],
    ['OPENAI', 'gpt-5.2'],
    ['OPENAI', 'gpt-5.4'],
    ['OPENAI', 'gpt-5.4-mini'],
    ['OPENAI', 'gpt-5.4-nano'],
    ['GEMINI', 'gemini-2.5-flash-lite'],
  ])('lists thinking off for %s %s', (provider, key) => {
    expect(syncEffortFields(model(key), provider).effortValues).toContain('none');
  });

  it('falls back to the documented table for an exact id only', () => {
    expect(syncEffortFields(model('grok-4.3'), 'GROK')).toEqual({
      effortValues: ['none', 'low', 'medium'],
    });
    expect(syncEffortFields(model('grok-4.3-preview'), 'GROK')).toEqual({});
    expect(syncEffortFields(model('gpt-5.5'), 'OLLAMA')).toEqual({});
  });
});
