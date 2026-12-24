import { describe, expect, it } from 'vitest';

import { ASSISTANT_ROLE_PICKER_RULES } from '@/constants/smart-router-admin.constants';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { RouterProvider } from '@/enums/router-configuration.enum';
import type { GroupedModels } from '@/types/component.types';
import {
  assistantModelFromPickerValue,
  assistantModelPickerGroups,
  deploymentPickerGroups,
  routingDeployments,
} from '@/utilities/assistant-model-picker.utility';

const group = (provider: string, models: [string, ModelCapabilityBadge[]?][]): GroupedModels => ({
  provider,
  label: provider,
  models: models.map(([model, capabilities]) => ({
    provider,
    model,
    displayName: model,
    capabilities,
    isLocked: true,
  })),
});

const catalogue: GroupedModels[] = [
  group('local-llamacpp', [['frontier:q4']]),
  group('local-ollama', [['gemma3:4b']]),
  group('OLLAMA', [['gpt-oss:120b'], ['gemma4:31b', [ModelCapabilityBadge.Vision]]]),
  group('OPENAI', [['gpt-5.1', [ModelCapabilityBadge.Vision]], ['tts-1']]),
  group('GEMINI', [
    ['gemini-3.1-flash-lite'],
    ['gemini-3.8-flash-lite-tts', [ModelCapabilityBadge.AudioOutput]],
  ]),
  group('GROK', [['grok-4'], ['grok-tts']]),
  group('OPENROUTER', [
    ['openai/gpt-5.1'],
    ['elevenlabs/eleven-v4-turbo', [ModelCapabilityBadge.AudioOutput]],
    ['elevenlabs/eleven-v4'],
    ['google/lyria-3', [ModelCapabilityBadge.AudioOutput]],
  ]),
  group('GROQ', [['llama-4']]),
  group('IMAGE_OPENAI', [['gpt-image-1', [ModelCapabilityBadge.ImageOutput]]]),
];

const offered = (role: string): string[] =>
  assistantModelPickerGroups(catalogue, ASSISTANT_ROLE_PICKER_RULES[role]!).flatMap((item) =>
    item.options.map((option) => option.value),
  );

describe('assistantModelPickerGroups', () => {
  it('offers the council every Ollama model only', () => {
    expect(offered('HARNESS_COUNCIL')).toEqual([
      'local-ollama::gemma3:4b',
      'OLLAMA::gpt-oss:120b',
      'OLLAMA::gemma4:31b',
    ]);
  });

  // 2026-12-24: Gemini is the research gate's last backup; routing-service accepts the same three providers.
  it('offers the research gate every Ollama model and the Gemini text models, nothing else', () => {
    expect(offered('RESEARCH_GATE')).toEqual([
      'local-ollama::gemma3:4b',
      'OLLAMA::gpt-oss:120b',
      'OLLAMA::gemma4:31b',
      'GEMINI::gemini-3.1-flash-lite',
    ]);
  });

  it('offers the file writer every provider that answers in text', () => {
    expect(offered('FILE_WRITER')).toEqual([
      'local-ollama::gemma3:4b',
      'OLLAMA::gpt-oss:120b',
      'OLLAMA::gemma4:31b',
      'OPENAI::gpt-5.1',
      'OPENAI::tts-1',
      'GEMINI::gemini-3.1-flash-lite',
      'GROK::grok-4',
      'GROK::grok-tts',
      'OPENROUTER::openai/gpt-5.1',
      'OPENROUTER::elevenlabs/eleven-v4',
      'GROQ::llama-4',
    ]);
  });

  it('offers the vision helper only models that can see', () => {
    expect(offered('VISION_HELPER')).toEqual(['OLLAMA::gemma4:31b', 'OPENAI::gpt-5.1']);
  });

  // 2026-12-24: routing-service accepts Gemini, xAI, OpenRouter and OpenAI for TTS_VOICE.
  it('offers read aloud only speech models, from the four providers routing accepts', () => {
    expect(offered('TTS_VOICE')).toEqual([
      'OPENAI::tts-1',
      'GEMINI::gemini-3.8-flash-lite-tts',
      'GROK::grok-tts',
      'OPENROUTER::elevenlabs/eleven-v4-turbo',
    ]);
  });

  it('offers an OpenRouter voice the catalogue marks as audio output, not a music model or a text model', () => {
    const voices = offered('TTS_VOICE');
    expect(voices).toContain('OPENROUTER::elevenlabs/eleven-v4-turbo');
    expect(voices).not.toContain('OPENROUTER::google/lyria-3');
    expect(voices).not.toContain('OPENROUTER::openai/gpt-5.1');
    expect(voices).not.toContain('GROK::grok-4');
  });

  it('offers no provider routing refuses for read aloud', () => {
    expect(offered('TTS_VOICE').some((value) => value.startsWith('GROQ::'))).toBe(false);
    expect(ASSISTANT_ROLE_PICKER_RULES['TTS_VOICE']?.providers).toEqual([
      RouterProvider.GEMINI,
      RouterProvider.GROK,
      RouterProvider.OPENROUTER,
      RouterProvider.OPENAI,
    ]);
  });

  it('never locks a model: the platform pays for these calls', () => {
    const groups = assistantModelPickerGroups(
      catalogue,
      ASSISTANT_ROLE_PICKER_RULES['FILE_WRITER']!,
    );
    expect(groups.flatMap((item) => item.options).some((option) => option.isLocked)).toBe(false);
  });
});

describe('assistantModelFromPickerValue', () => {
  it.each([
    ['OLLAMA::gpt-oss:120b', RouterProvider.OLLAMA_CLOUD, 'gpt-oss:120b'],
    ['local-ollama::gemma3:4b', RouterProvider.OLLAMA, 'gemma3:4b'],
    ['GROQ::llama-4', RouterProvider.GROQ, 'llama-4'],
  ])('stores %s under the router name', (value, provider, modelAlias) => {
    expect(assistantModelFromPickerValue(value)).toEqual({ provider, modelAlias });
  });

  it.each(['local-llamacpp::frontier:q4', 'IMAGE_OPENAI::gpt-image-1', 'nonsense'])(
    'refuses %s',
    (value) => {
      expect(assistantModelFromPickerValue(value)).toBeNull();
    },
  );
});

describe('routingDeployments', () => {
  const deployment = (id: string, providerModelId: string, isValidated = false) => ({
    id,
    provider: RouterProvider.OPENAI,
    providerModelId,
    isValidated,
  });

  it('lists a model once, keeping the validated deployment', () => {
    const rows = routingDeployments([
      deployment('a', 'gpt-5.1'),
      deployment('b', 'gpt-5.1', true),
      deployment('c', 'gpt-5.1'),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['b']);
  });

  it.each(['chatgpt-image-latest', 'tts-1', 'whisper-1', 'text-embedding-3-small', 'sora-2'])(
    'leaves out %s, which cannot route a message',
    (providerModelId) => {
      expect(routingDeployments([deployment('a', providerModelId)])).toEqual([]);
    },
  );
});

describe('deploymentPickerGroups', () => {
  it('groups deployments by provider and marks the unvalidated ones', () => {
    const groups = deploymentPickerGroups(
      [
        { id: 'a', provider: RouterProvider.GROQ, providerModelId: 'llama-4', isValidated: false },
        { id: 'b', provider: RouterProvider.OPENAI, providerModelId: 'gpt-5.1', isValidated: true },
      ],
      (key) => key,
    );
    expect(groups.map((item) => item.label)).toEqual([
      'Groq',
      'smartRouterAdmin.enums.provider.OPENAI',
    ]);
    expect(groups[0]?.options[0]?.specifications).toEqual([
      'smartRouterAdmin.entryForm.modelUnvalidatedSuffix',
    ]);
    expect(groups[1]?.options[0]?.specifications).toBeUndefined();
  });
});
