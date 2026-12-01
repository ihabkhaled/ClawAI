import { HighlightModelApiStyle } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels, ModelSelection } from '@/types/component.types';
import {
  platformModelCatalog,
  platformModelChainView,
  platformModelRefFromValue,
  platformModelRefsWithStyles,
} from '@/utilities/platform-model-chain.utility';

function model(
  provider: string,
  name: string,
  extra: Partial<ModelSelection> = {},
): ModelSelection {
  return { provider, model: name, displayName: name, ...extra };
}

const GROUPED: GroupedModels[] = [
  {
    provider: 'local-ollama',
    label: 'Ollama (Local)',
    models: [model('local-ollama', 'qwen3:1.7b')],
  },
  {
    provider: 'GEMINI',
    label: 'Google Gemini',
    models: [
      model('GEMINI', 'models/gemini-3.1-flash-lite', {
        capabilities: [ModelCapabilityBadge.Vision],
        isLocked: true,
        outsideAllowance: true,
      }),
      model('GEMINI', 'models/gemini-text-only'),
      model('GEMINI', 'models/gemini-2.5-flash-image', {
        capabilities: [ModelCapabilityBadge.Vision, ModelCapabilityBadge.ImageOutput],
      }),
      model('GEMINI', 'models/veo-3.0', { capabilities: [ModelCapabilityBadge.VideoOutput] }),
      model('GEMINI', 'models/gemini-tts', { capabilities: [ModelCapabilityBadge.AudioOutput] }),
    ],
  },
  { provider: 'OLLAMA', label: 'Ollama (Connector)', models: [model('OLLAMA', 'gemma4:31b')] },
  { provider: 'OPENAI', label: 'OpenAI', models: [model('OPENAI', 'gpt-5')] },
  { provider: 'IMAGE_GEMINI', label: 'Gemini (Image)', models: [model('IMAGE_GEMINI', 'imagen')] },
];

const valuesOf = (groups: { options: { value: string }[] }[]): string[] =>
  groups.flatMap((group) => group.options.map((option) => option.value));

const LABELS = { group: 'saved-group', tag: 'unavailable' };

describe('platformModelCatalog', () => {
  const catalog = platformModelCatalog(GROUPED, false);

  it('offers only text models on connectors the platform clients can call', () => {
    expect(valuesOf(catalog.text)).toEqual([
      'GEMINI::models/gemini-3.1-flash-lite',
      'GEMINI::models/gemini-text-only',
      'OLLAMA::gemma4:31b',
    ]);
  });

  it('offers only image-capable models for a chain that sends frames', () => {
    expect(valuesOf(catalog.vision)).toEqual(['GEMINI::models/gemini-3.1-flash-lite']);
  });

  it('never locks or dims a model because of the admin plan: the platform pays', () => {
    const option = catalog.text[0]?.options[0];
    expect(option?.isLocked).toBe(false);
    expect(option?.outsideAllowance).toBe(false);
  });

  it('is unknown while loading and when no callable connector is listed', () => {
    expect(catalog.isKnown).toBe(true);
    expect(platformModelCatalog(GROUPED, true).isKnown).toBe(false);
    expect(platformModelCatalog([GROUPED[0] as GroupedModels], false).isKnown).toBe(false);
  });
});

describe('platformModelRefFromValue', () => {
  it('takes connector and model from one choice and derives the request style', () => {
    expect(platformModelRefFromValue('GEMINI::models/gemini-3.1-flash-lite')).toEqual({
      connector: 'GEMINI',
      model: 'models/gemini-3.1-flash-lite',
      style: HighlightModelApiStyle.OPENAI_COMPAT,
    });
    expect(platformModelRefFromValue('OLLAMA::gemma4:31b')?.style).toBe(
      HighlightModelApiStyle.OLLAMA,
    );
  });

  it.each(['OPENAI::gpt-5', 'local-ollama::qwen3:1.7b', 'garbage', null])('refuses %s', (value) => {
    expect(platformModelRefFromValue(value)).toBeNull();
  });
});

describe('platformModelRefsWithStyles', () => {
  it('repairs a stored wrong style and leaves an unknown connector as stored', () => {
    expect(
      platformModelRefsWithStyles([
        { connector: 'GEMINI', model: 'flash', style: HighlightModelApiStyle.OLLAMA },
        { connector: 'OTHER', model: 'x', style: HighlightModelApiStyle.OLLAMA },
      ]),
    ).toEqual([
      { connector: 'GEMINI', model: 'flash', style: HighlightModelApiStyle.OPENAI_COMPAT },
      { connector: 'OTHER', model: 'x', style: HighlightModelApiStyle.OLLAMA },
    ]);
  });
});

describe('platformModelChainView', () => {
  const catalog = platformModelCatalog(GROUPED, false);

  it('selects the catalog row of a saved model under any spelling of its id', () => {
    const view = platformModelChainView(
      catalog.text,
      [{ connector: 'GEMINI', model: 'gemini-3.1-flash-lite' }],
      true,
      LABELS,
    );
    expect(view.rows).toEqual([
      { value: 'GEMINI::models/gemini-3.1-flash-lite', isUnavailable: false },
    ]);
    expect(view.groups).toEqual(catalog.text);
  });

  it('keeps a saved model that is no longer listed, marked and not choosable', () => {
    const view = platformModelChainView(
      catalog.vision,
      [
        { connector: 'GEMINI', model: 'gemini-text-only' },
        { connector: 'GEMINI', model: 'gemini-text-only' },
      ],
      true,
      LABELS,
    );
    expect(view.rows).toEqual([
      { value: 'GEMINI::gemini-text-only', isUnavailable: true },
      { value: 'GEMINI::gemini-text-only', isUnavailable: true },
    ]);
    expect(view.groups[0]).toMatchObject({
      label: 'saved-group',
      options: [
        {
          value: 'GEMINI::gemini-text-only',
          label: 'gemini-text-only',
          isLocked: true,
          lockedLabel: 'unavailable',
        },
      ],
    });
  });

  it('marks nothing unavailable while the catalog is not known', () => {
    const view = platformModelChainView(
      [],
      [{ connector: 'GEMINI', model: 'flash' }],
      false,
      LABELS,
    );
    expect(view.rows).toEqual([{ value: 'GEMINI::flash', isUnavailable: false }]);
    expect(valuesOf(view.groups)).toEqual(['GEMINI::flash']);
    expect(view.groups[0]?.options[0]?.lockedLabel).toBeUndefined();
  });
});
