import { ModelCostClass } from '@claw/shared-types';

import { ollamaCloudPricePairs, shownCostClass } from '../model-cost-band.utility';
import { costClassKey } from '../model-cost-class-key.utility';

describe('model cost band shown in the picker', () => {
  const classes = new Map([
    [costClassKey('OLLAMA_CLOUD', 'kimi-k3.1-pro'), ModelCostClass.PREMIUM],
  ]);

  it('asks the cloud price list only for Ollama connector models', () => {
    expect(
      ollamaCloudPricePairs([
        { provider: 'OLLAMA', model: 'kimi-k3.1-pro' },
        { provider: 'local-ollama', model: 'llama3.2' },
        { provider: 'OPENAI', model: 'gpt-5' },
      ]),
    ).toEqual([{ provider: 'OLLAMA_CLOUD', model: 'kimi-k3.1-pro' }]);
  });

  it('shows the published band of a priced cloud model, never FREE', () => {
    expect(shownCostClass('OLLAMA', 'kimi-k3.1-pro', ModelCostClass.FREE, classes)).toBe(
      ModelCostClass.PREMIUM,
    );
  });

  it('shows no band for a cloud model nobody has priced', () => {
    expect(shownCostClass('OLLAMA', 'mystery', ModelCostClass.FREE, classes)).toBeUndefined();
  });

  it('keeps a local model free and every other provider unchanged', () => {
    expect(shownCostClass('local-ollama', 'llama3.2', ModelCostClass.FREE, classes)).toBe(
      ModelCostClass.FREE,
    );
    expect(shownCostClass('OPENAI', 'gpt-5', ModelCostClass.ULTRA, classes)).toBe(
      ModelCostClass.ULTRA,
    );
  });

  it('shows the mark from the price over the stored class, and none for a stand-in price', () => {
    const bands = new Map([
      [costClassKey('ANTHROPIC', 'claude-haiku-5-5'), ModelCostClass.CHEAP],
      [costClassKey('OPENAI', 'stand-in'), null],
    ]);
    const haiku = shownCostClass(
      'ANTHROPIC',
      'claude-haiku-5-5',
      ModelCostClass.ULTRA,
      classes,
      bands,
    );
    expect(haiku).toBe(ModelCostClass.CHEAP);
    expect(shownCostClass('OPENAI', 'stand-in', ModelCostClass.ULTRA, classes, bands)).toBe(
      undefined,
    );
  });
});
