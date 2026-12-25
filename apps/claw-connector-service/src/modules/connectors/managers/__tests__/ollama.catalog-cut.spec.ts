import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OLLAMA_CATALOG_MAX_MODELS } from '../../constants/ollama.constants';
import { OllamaAdapter } from '../adapters/ollama.adapter';

const listed = Array.from({ length: OLLAMA_CATALOG_MAX_MODELS + 5 }, (_, i) => ({
  modelKey: `cloud-${String(i)}`,
}));

describe('Ollama catalogue cut', () => {
  afterEach(() => vi.restoreAllMocks());

  it('says how many models were kept of how many found', async () => {
    const adapter = new OllamaAdapter();
    const parts = adapter as unknown as Record<string, () => Promise<unknown>>;
    vi.spyOn(parts, 'fetchCloudModels').mockResolvedValue(listed);
    vi.spyOn(parts, 'withShownModelFacts').mockResolvedValue(listed);
    vi.spyOn(parts, 'fetchPublicCatalog').mockResolvedValue([]);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const models = await adapter.syncModels({
      apiKey: 'made-up',
      baseUrl: 'http://ollama.invalid',
    } as never);

    expect(models).toHaveLength(OLLAMA_CATALOG_MAX_MODELS);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `keeping ${String(OLLAMA_CATALOG_MAX_MODELS)} of ${String(listed.length)}`,
      ),
    );
  });
});
