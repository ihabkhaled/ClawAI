import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { useAvailableModels } from '@/hooks/chat/use-available-models';
import type { ConnectorModel } from '@/types';

vi.mock('@/hooks/chat/use-local-model-availability', () => ({
  useLocalModelAvailability: () => ({ availability: null, isLoading: false }),
}));

vi.mock('@/hooks/feature-access/use-feature-access', async () => ({
  useFeatureAccess: (await import('@/test/fixtures/feature-access.fixture')).allowedFeatureAccess,
}));

const mockUseAllModels = vi.fn();
const mockUseLocalModels = vi.fn();
const mockUseFrontierCatalog = vi.fn();
const mockIsLocked = vi.fn((_provider: string, _model: string) => false);
const mockGetCostInfo = vi.fn(
  (_provider: string, _model: string): { costClass?: string; coveredByAllowance?: boolean } => ({}),
);

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, string>) =>
      params === undefined ? key : `${key}=${params['value'] ?? ''}`,
  }),
}));

const mockSizes = vi.fn((_provider: string, ..._keys: string[]): unknown => undefined);

vi.mock('@/hooks/chat/use-model-sizes', () => ({
  useModelSizes: () => ({ lookup: mockSizes, isLoading: false }),
}));

vi.mock('@/hooks/chat/use-model-plan-access', () => ({
  useModelPlanAccess: () => ({
    isLocked: mockIsLocked,
    isHidden: () => false,
    getCostInfo: mockGetCostInfo,
  }),
}));

vi.mock('@/hooks/chat/use-available-connector-models', () => ({
  useAvailableConnectorModels: () => mockUseAllModels(),
}));

vi.mock('@/hooks/ollama/use-local-models', () => ({
  useLocalModels: () => mockUseLocalModels(),
}));

vi.mock('@/hooks/local-frontier/use-frontier-catalog', () => ({
  useFrontierCatalog: () => mockUseFrontierCatalog(),
}));

describe('useAvailableModels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAllModels.mockReturnValue({
      models: [
        {
          provider: 'OLLAMA',
          modelKey: 'glm4:latest',
          displayName: 'glm4:latest',
        },
        {
          provider: 'OLLAMA',
          modelKey: 'glm-5.1:cloud',
          displayName: 'glm-5.1:cloud',
        },
        {
          provider: 'OPENAI',
          modelKey: 'gpt-4o',
          displayName: 'GPT-4o',
        },
      ] as unknown as ConnectorModel[],
      isLoading: false,
      isError: false,
      providerFilter: null,
      lifecycleFilter: '',
      setProviderFilter: vi.fn(),
      setLifecycleFilter: vi.fn(),
      totalModels: 3,
    });

    mockUseLocalModels.mockReturnValue({
      models: [
        {
          name: 'glm4',
          tag: 'latest',
          family: 'glm',
          isInstalled: true,
          roles: [],
          category: null,
        },
      ],
      isLoading: false,
    });

    mockUseFrontierCatalog.mockReturnValue({
      data: { data: [] },
      isLoading: false,
    });
  });

  it('keeps local Ollama models separate from Ollama connector models', () => {
    const { result } = renderHook(() => useAvailableModels());

    const localGroup = result.current.groupedModels.find(
      (group) => group.provider === 'local-ollama',
    );
    const ollamaGroup = result.current.groupedModels.find((group) => group.provider === 'OLLAMA');

    expect(localGroup?.models).toEqual([
      expect.objectContaining({
        provider: 'local-ollama',
        model: 'glm4',
      }),
    ]);
    expect(ollamaGroup?.models).toEqual([
      expect.objectContaining({
        provider: 'OLLAMA',
        model: 'glm-5.1:cloud',
      }),
    ]);
  });

  describe('local-llamacpp frontier integration', () => {
    it('includes only READY frontier entries under local-llamacpp group', () => {
      mockUseFrontierCatalog.mockReturnValue({
        data: {
          data: [
            {
              id: 'a',
              name: 'glm-5.1',
              tag: 'Q4_K_M',
              displayName: 'GLM-5.1',
              parameterCount: '754B',
              downloadStatus: 'READY',
            },
            {
              id: 'b',
              name: 'kimi-k2',
              tag: 'Q3_K_M',
              displayName: 'Kimi K2',
              parameterCount: '1T',
              downloadStatus: 'AVAILABLE',
            },
            {
              id: 'c',
              name: 'deepseek-v3.2',
              tag: 'Q4_K_M',
              displayName: 'DeepSeek V3.2',
              parameterCount: '671B',
              downloadStatus: 'PULLING',
            },
          ],
        },
        isLoading: false,
      });

      const { result } = renderHook(() => useAvailableModels());
      const frontierGroup = result.current.groupedModels.find(
        (g) => g.provider === 'local-llamacpp',
      );

      expect(frontierGroup).toBeDefined();
      expect(frontierGroup?.label).toBe('llama.cpp Frontier (Local)');
      expect(frontierGroup?.models).toHaveLength(1);
      expect(frontierGroup?.models[0]).toEqual(
        expect.objectContaining({
          provider: 'local-llamacpp',
          model: 'glm-5.1:Q4_K_M',
          displayName: 'GLM-5.1 (754B)',
        }),
      );
    });

    it('omits local-llamacpp group when no frontier entries are READY', () => {
      mockUseFrontierCatalog.mockReturnValue({
        data: {
          data: [
            {
              id: 'a',
              name: 'glm-5.1',
              tag: 'Q4_K_M',
              displayName: 'GLM-5.1',
              parameterCount: '754B',
              downloadStatus: 'AVAILABLE',
            },
          ],
        },
        isLoading: false,
      });

      const { result } = renderHook(() => useAvailableModels());
      expect(
        result.current.groupedModels.find((g) => g.provider === 'local-llamacpp'),
      ).toBeUndefined();
    });

    it('sorts local-ollama first, then local-llamacpp, then alphabetical cloud groups', () => {
      mockUseFrontierCatalog.mockReturnValue({
        data: {
          data: [
            {
              id: 'a',
              name: 'glm-5.1',
              tag: 'Q4_K_M',
              displayName: 'GLM-5.1',
              parameterCount: '754B',
              downloadStatus: 'READY',
            },
          ],
        },
        isLoading: false,
      });

      const { result } = renderHook(() => useAvailableModels());
      const order = result.current.groupedModels.map((g) => g.provider);

      const localOllamaIdx = order.indexOf('local-ollama');
      const localFrontierIdx = order.indexOf('local-llamacpp');
      const ollamaCloudIdx = order.indexOf('OLLAMA');

      expect(localOllamaIdx).toBeGreaterThanOrEqual(0);
      expect(localFrontierIdx).toBeGreaterThan(localOllamaIdx);
      expect(ollamaCloudIdx).toBeGreaterThan(localFrontierIdx);
    });

    it('reflects loading state from frontier query', () => {
      mockUseFrontierCatalog.mockReturnValue({ data: undefined, isLoading: true });
      const { result } = renderHook(() => useAvailableModels());
      expect(result.current.isLoading).toBe(true);
    });
  });
});

describe('useAvailableModels image capabilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLocalModels.mockReturnValue({ models: [], isLoading: false });
    mockUseFrontierCatalog.mockReturnValue({ data: { data: [] } });
  });

  function providersFor(models: unknown[]): string[] {
    mockUseAllModels.mockReturnValue({ models, isLoading: false, isError: false });
    const { result } = renderHook(() => useAvailableModels());
    return result.current.groupedModels.map((g) => g.provider);
  }

  // These three were pushed unconditionally, so the composer advertised image
  // models on an install with no Google or OpenAI connector and no local
  // runtime. Picking one returned 403 "The selected model is not available",
  // which reads as a broken product rather than a missing connector.
  it('hides every image capability when no connector backs one', () => {
    const providers = providersFor([
      { provider: 'ANTHROPIC', modelKey: 'claude-x', displayName: 'Claude X' },
    ]);

    expect(providers).not.toContain('IMAGE_GEMINI');
    expect(providers).not.toContain('IMAGE_OPENAI');
    expect(providers).not.toContain('IMAGE_LOCAL');
  });

  it('offers Gemini image only when the Google connector has models', () => {
    // Image generation borrows that connector's API key, so its presence is the
    // same credential image-service will resolve when the request arrives.
    const providers = providersFor([
      { provider: 'GEMINI', modelKey: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
    ]);

    expect(providers).toContain('IMAGE_GEMINI');
    expect(providers).not.toContain('IMAGE_OPENAI');
  });

  it('offers OpenAI image generation only when the OpenAI connector has models', () => {
    const providers = providersFor([
      { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
    ]);

    expect(providers).toContain('IMAGE_OPENAI');
    expect(providers).not.toContain('IMAGE_GEMINI');
  });

  it('hides local Stable Diffusion unless the local runtime is present', () => {
    // SDXL runs in the opt-in local-ai compose profile, so a cloud-only install
    // must never be offered it.
    const providers = providersFor([
      { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
    ]);

    expect(providers).not.toContain('IMAGE_LOCAL');
  });

  it('offers local Stable Diffusion when local models are installed', () => {
    mockUseLocalModels.mockReturnValue({
      models: [{ name: 'glm4', tag: 'latest', isInstalled: true, family: 'glm', roles: [] }],
      isLoading: false,
    });
    const providers = providersFor([]);

    expect(providers).toContain('IMAGE_LOCAL');
  });
});

describe('useAvailableModels capability badges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLocalModels.mockReturnValue({ models: [], isLoading: false });
    mockUseFrontierCatalog.mockReturnValue({ data: { data: [] } });
  });

  it('badges each row from its OWN flags — never from the provider', () => {
    mockUseAllModels.mockReturnValue({
      models: [
        {
          provider: 'GEMINI',
          modelKey: 'gemini-2.5-pro',
          displayName: 'Gemini 2.5 Pro',
          supportsVision: true,
          supportsAudio: true,
          supportsVideoInput: true,
        },
        {
          provider: 'GEMINI',
          modelKey: 'gemini-embedding',
          displayName: 'Gemini Embedding',
          supportsVision: false,
          supportsAudio: false,
          supportsVideoInput: false,
        },
      ],
      isLoading: false,
    });
    const { result } = renderHook(() => useAvailableModels());
    const gemini = result.current.groupedModels.find((group) => group.provider === 'GEMINI');

    expect(gemini?.models.find((m) => m.model === 'gemini-2.5-pro')?.capabilities).toEqual([
      ModelCapabilityBadge.Vision,
      ModelCapabilityBadge.AudioInput,
      ModelCapabilityBadge.VideoInput,
    ]);
    // Same (vision-capable) provider, text-only row: no Vision badge.
    expect(gemini?.models.find((m) => m.model === 'gemini-embedding')?.capabilities).toEqual([]);
    // Image-generation entries say they output images.
    const image = result.current.groupedModels.find((group) => group.provider === 'IMAGE_GEMINI');
    expect(image?.models[0]?.capabilities).toEqual([ModelCapabilityBadge.ImageOutput]);
  });

  it('marks a cloud model the plan does not include, and never a local one', () => {
    mockUseAllModels.mockReturnValue({
      models: [
        { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
        { provider: 'OLLAMA', modelKey: 'glm-5.1:cloud', displayName: 'glm-5.1:cloud' },
      ] as unknown as ConnectorModel[],
      isLoading: false,
    });
    mockUseLocalModels.mockReturnValue({ models: [], isLoading: false });
    mockIsLocked.mockImplementation(
      (provider, model) => provider === 'OPENAI' && model === 'gpt-4o',
    );

    const { result } = renderHook(() => useAvailableModels());

    const all = result.current.groupedModels.flatMap((group) => group.models);
    expect(all.find((model) => model.model === 'gpt-4o')?.isLocked).toBe(true);
    expect(all.find((model) => model.model === 'glm-5.1:cloud')?.isLocked).toBe(false);
    expect(
      all.filter((model) => model.provider.startsWith('local-')).every((model) => !model.isLocked),
    ).toBe(true);
  });

  it('carries the cost band and flags only coveredByAllowance === false', () => {
    mockUseAllModels.mockReturnValue({
      models: [
        { provider: 'OPENAI', modelKey: 'gpt-4o', displayName: 'GPT-4o' },
        { provider: 'GEMINI', modelKey: 'flash', displayName: 'Flash' },
        { provider: 'GROK', modelKey: 'g', displayName: 'G' },
      ] as unknown as ConnectorModel[],
      isLoading: false,
    });
    mockUseLocalModels.mockReturnValue({ models: [], isLoading: false });
    const costs: Record<string, { costClass: string; coveredByAllowance: boolean }> = {
      'gpt-4o': { costClass: 'PREMIUM', coveredByAllowance: false },
      flash: { costClass: 'FREE', coveredByAllowance: true },
    };
    mockGetCostInfo.mockImplementation((_provider, model) => costs[model] ?? {});

    const { result } = renderHook(() => useAvailableModels());

    const all = result.current.groupedModels.flatMap((group) => group.models);
    const gpt = all.find((model) => model.model === 'gpt-4o');
    expect(gpt?.costClass).toBe('PREMIUM');
    expect(gpt?.outsideAllowance).toBe(true);
    expect(all.find((model) => model.model === 'flash')?.outsideAllowance).toBeUndefined();
    expect(all.find((model) => model.model === 'g')?.costClass).toBeUndefined();
  });

  // ADR-234: every model carries "<context> · <params>" beside its name.
  describe('model size', () => {
    const sizeOf = (
      provider: string,
      model: string,
    ): { label: string; title: string } | undefined =>
      renderHook(() => useAvailableModels())
        .result.current.groupedModels.flatMap((group) => group.models)
        .find((entry) => entry.provider === provider && entry.model === model)?.scale;

    it('writes the connector window and the registry parameter count on a cloud model', () => {
      mockUseAllModels.mockReturnValue({
        models: [
          {
            provider: 'OPENROUTER',
            modelKey: 'moonshotai/kimi-k2',
            displayName: 'Kimi K2',
            maxContextTokens: 262_144,
          },
        ],
        isLoading: false,
      });
      mockSizes.mockImplementation((provider, ...keys) =>
        provider === 'OPENROUTER' && keys.includes('moonshotai/kimi-k2')
          ? {
              contextWindowTokens: 8_192,
              parameterCountBillions: 1000,
              activeParameterCountBillions: 32,
            }
          : undefined,
      );

      const scale = sizeOf('OPENROUTER', 'moonshotai/kimi-k2');

      expect(scale?.label).toBe('modelScale.context=256K · modelScale.parameters=1T');
      expect(scale?.title).toContain('modelScale.activeNote=32B');
    });

    it('shows the window alone for a closed model the registry has no count for', () => {
      mockUseAllModels.mockReturnValue({
        models: [
          {
            provider: 'OPENAI',
            modelKey: 'gpt-5.4',
            displayName: 'GPT 5.4',
            maxContextTokens: 400_000,
          },
        ],
        isLoading: false,
      });
      mockSizes.mockReturnValue({
        contextWindowTokens: 400_000,
        parameterCountBillions: null,
        activeParameterCountBillions: null,
      });

      expect(sizeOf('OPENAI', 'gpt-5.4')?.label).toBe('modelScale.context=400K');
    });

    it('shows no label at all when nothing about the size is known', () => {
      mockUseAllModels.mockReturnValue({
        models: [{ provider: 'OPENAI', modelKey: 'mystery', displayName: 'Mystery' }],
        isLoading: false,
      });
      mockSizes.mockReturnValue(undefined);

      expect(sizeOf('OPENAI', 'mystery')).toBeUndefined();
    });

    it("reads a local Ollama model's size from the file Ollama reports", () => {
      mockUseAllModels.mockReturnValue({ models: [], isLoading: false });
      mockUseLocalModels.mockReturnValue({
        models: [
          {
            name: 'qwen3',
            tag: '8b',
            family: 'qwen',
            parameters: '8.2B',
            isInstalled: true,
            roles: [],
            category: null,
          },
        ],
        isLoading: false,
      });
      mockSizes.mockReturnValue({
        contextWindowTokens: 40_960,
        parameterCountBillions: 7,
        activeParameterCountBillions: null,
      });

      // 40,960 tokens is 40 x 1024: written "40K", not "41K".
      expect(sizeOf('local-ollama', 'qwen3:8b')?.label).toBe(
        'modelScale.context=40K · modelScale.parameters=8.2B',
      );
    });

    it("uses the llama.cpp catalog's own numbers for a downloaded frontier model", () => {
      mockUseAllModels.mockReturnValue({ models: [], isLoading: false });
      mockUseFrontierCatalog.mockReturnValue({
        data: {
          data: [
            {
              name: 'glm-4.5-air',
              tag: 'q4',
              displayName: 'GLM 4.5 Air',
              parameterCount: '106B (12B active)',
              totalParamsB: 106,
              activeParamsB: 12,
              contextLength: 131_072,
              downloadStatus: 'READY',
            },
          ],
        },
        isLoading: false,
      });

      const scale = sizeOf('local-llamacpp', 'glm-4.5-air:q4');

      expect(scale?.label).toBe('modelScale.context=128K · modelScale.parameters=106B');
      expect(scale?.title).toContain('modelScale.activeNote=12B');
    });
  });
});
