import { describe, expect, it } from 'vitest';

import { Locale } from '../../enums/locale.enum';
import { resolveTranslation } from '../../lib/i18n/translation-resolver';
import { getDictionary } from '../../lib/i18n/translations';
import type { JudgeModelOption } from '../../types/chat.types';
import type { GroupedModels } from '../../types/component.types';
import type { LocalModel } from '../../types/routing.types';
import {
  getLocalModelSpecificationLabels,
  groupedModelsToPickerGroups,
  judgeModelOptionsToPickerGroups,
} from '../model-selector.utility';

const t = (key: string): string => resolveTranslation(getDictionary(Locale.EN), key);

function createLocalModel(overrides: Partial<LocalModel> = {}): LocalModel {
  return {
    id: 'model-1',
    name: 'llama3',
    tag: 'latest',
    runtime: 'OLLAMA',
    sizeBytes: null,
    family: 'llama',
    parameters: '8B',
    category: null,
    isInstalled: true,
    roles: [],
    ...overrides,
  };
}

describe('model-selector.utility', () => {
  it('uses active Ollama role assignments as model specifications', () => {
    const labels = getLocalModelSpecificationLabels(
      createLocalModel({
        roles: [
          { role: 'ROUTER', isActive: true },
          { role: 'LOCAL_THINKING', isActive: true },
          { role: 'LOCAL_CODING', isActive: false },
        ],
      }),
      t,
    );

    expect(labels).toEqual(['Routing', 'Thinking']);
  });

  it('falls back to the catalog category when there are no active roles', () => {
    const labels = getLocalModelSpecificationLabels(createLocalModel({ category: 'REASONING' }), t);

    expect(labels).toEqual(['Reasoning']);
  });

  it('defaults unclassified local models to chatting', () => {
    const labels = getLocalModelSpecificationLabels(createLocalModel(), t);

    expect(labels).toEqual(['Chatting']);
  });
});

describe('groupedModelsToPickerGroups', () => {
  it('flattens each group into normalized options with encoded values', () => {
    const groupedModels: GroupedModels[] = [
      {
        provider: 'local-ollama',
        label: 'Ollama (Local)',
        models: [
          { provider: 'local-ollama', model: 'qwen3:1.7b', displayName: 'qwen3:1.7b (local)' },
        ],
      },
      {
        provider: 'OPENAI',
        label: 'OpenAI',
        models: [{ provider: 'OPENAI', model: 'gpt-4.1', displayName: 'GPT-4.1' }],
      },
    ];

    expect(groupedModelsToPickerGroups(groupedModels)).toEqual([
      {
        key: 'local-ollama',
        label: 'Ollama (Local)',
        options: [
          {
            value: 'local-ollama::qwen3:1.7b',
            label: 'qwen3:1.7b (local)',
            specifications: undefined,
          },
        ],
      },
      {
        key: 'OPENAI',
        label: 'OpenAI',
        options: [{ value: 'OPENAI::gpt-4.1', label: 'GPT-4.1', specifications: undefined }],
      },
    ]);
  });

  it('returns an empty array for an empty catalog', () => {
    expect(groupedModelsToPickerGroups([])).toEqual([]);
  });
});

describe('judgeModelOptionsToPickerGroups', () => {
  it('wraps concrete options in a single ungrouped group', () => {
    const options: JudgeModelOption[] = [
      { value: 'OPENAI:gpt-4.1', label: 'OPENAI · gpt-4.1' },
      { value: 'gemma3:4b', label: 'gemma3:4b' },
    ];

    expect(judgeModelOptionsToPickerGroups(options)).toEqual([
      {
        key: 'judge-models',
        label: '',
        options: [
          { value: 'OPENAI:gpt-4.1', label: 'OPENAI · gpt-4.1' },
          { value: 'gemma3:4b', label: 'gemma3:4b' },
        ],
      },
    ]);
  });

  it('drops the null-value auto entry — ModelPicker renders its own autoOption instead', () => {
    const options: JudgeModelOption[] = [
      { value: null, label: 'Auto' },
      { value: 'gemma3:4b', label: 'gemma3:4b' },
    ];

    expect(judgeModelOptionsToPickerGroups(options)).toEqual([
      { key: 'judge-models', label: '', options: [{ value: 'gemma3:4b', label: 'gemma3:4b' }] },
    ]);
  });

  it('returns an empty array when every option is null-value (auto only)', () => {
    expect(judgeModelOptionsToPickerGroups([{ value: null, label: 'Auto' }])).toEqual([]);
  });
});

describe('plan lock on picker options', () => {
  it('carries the isLocked flag and its label onto the picker option', () => {
    const groups = groupedModelsToPickerGroups(
      [
        {
          provider: 'GROK',
          label: 'xAI',
          models: [
            { provider: 'GROK', model: 'grok-4.7', displayName: 'Grok 4.7', isLocked: true },
            { provider: 'GROK', model: 'grok-mini', displayName: 'Grok Mini' },
          ],
        },
      ],
      undefined,
      'Not on your plan',
    );

    expect(groups[0]?.options.map((option) => option.isLocked)).toEqual([true, undefined]);
    expect(groups[0]?.options.map((option) => option.lockedLabel)).toEqual([
      'Not on your plan',
      undefined,
    ]);
  });
});

describe('groupedModelsToPickerGroups size (ADR-234)', () => {
  it('forwards the size text of each model to its picker option', () => {
    const groups = groupedModelsToPickerGroups([
      {
        provider: 'OPENROUTER',
        label: 'OpenRouter',
        models: [
          {
            provider: 'OPENROUTER',
            model: 'moonshotai/kimi-k2',
            displayName: 'Kimi K2',
            scale: { label: '256K context · 1T params', title: '256K context · 1T params' },
          },
          { provider: 'OPENROUTER', model: 'mystery', displayName: 'Mystery' },
        ],
      },
    ]);

    expect(groups[0]?.options[0]?.scale?.label).toBe('256K context · 1T params');
    expect(groups[0]?.options[1]?.scale).toBeUndefined();
  });

  it('keeps the size on a judge or critic option', () => {
    const groups = judgeModelOptionsToPickerGroups([
      {
        value: 'OPENAI:gpt-5.4',
        label: 'OPENAI · GPT 5.4',
        scale: { label: '400K context', title: '400K context' },
      },
    ]);

    expect(groups[0]?.options[0]).toMatchObject({ scale: { label: '400K context' } });
  });
});
