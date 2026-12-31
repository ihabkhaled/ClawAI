import { parseAnthropicEffortValues, parseOllamaEffortValues } from '../listed-effort.utility';

describe('listed effort values', () => {
  it('reads the supported Anthropic levels only', () => {
    expect(
      parseAnthropicEffortValues({
        effort: { supported: true, low: { supported: true }, max: { supported: false } },
      }),
    ).toEqual(['low']);
    expect(parseAnthropicEffortValues(undefined)).toBeUndefined();
  });

  it('reads named Ollama levels and drops on/off values', () => {
    expect(parseOllamaEffortValues({ thinking: { values: [false, 'low', 'high'] } })).toEqual([
      'low',
      'high',
    ]);
    expect(parseOllamaEffortValues({ capabilities: ['thinking'] })).toBeUndefined();
  });
});
