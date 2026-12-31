import { describe, expect, it } from 'vitest';

import { withoutHiddenModels } from '@/utilities/model-plan-access.utility';

const model = (name: string) => ({ provider: 'OPENAI', model: name, displayName: name });

describe('withoutHiddenModels', () => {
  const groups = [{ provider: 'OPENAI', label: 'OpenAI', models: [model('astra'), model('mini')] }];

  it('leaves out a hidden model', () => {
    const shown = withoutHiddenModels(groups, (_provider, name) => name === 'astra');
    expect(shown[0]?.models.map((entry) => entry.model)).toEqual(['mini']);
  });

  it('drops a group left empty', () => {
    expect(withoutHiddenModels(groups, () => true)).toEqual([]);
  });
});
