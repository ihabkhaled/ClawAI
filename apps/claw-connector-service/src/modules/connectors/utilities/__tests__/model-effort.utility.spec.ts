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
      effortValues: ['low', 'medium', 'high'],
    });
    expect(syncEffortFields(model('models/gemini-3.5-flash-lite-tts'), 'GEMINI')).toEqual({});
  });

  it('falls back to the documented table for an exact id only', () => {
    expect(syncEffortFields(model('grok-4.3'), 'GROK')).toEqual({
      effortValues: ['low', 'medium'],
    });
    expect(syncEffortFields(model('grok-4.3-preview'), 'GROK')).toEqual({});
    expect(syncEffortFields(model('gpt-5.5'), 'OLLAMA')).toEqual({});
  });
});
