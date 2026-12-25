import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OllamaAdapter } from '../adapters/ollama.adapter';

const listed = Array.from({ length: 405 }, (_, i) => ({ modelKey: `cloud-${String(i)}` }));

describe('Ollama catalogue limit', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [undefined, 250],
    [100, 100],
    [400, 400],
  ])('with the setting at %s keeps %i and says how many were left out', async (set, kept) => {
    const adapter = new OllamaAdapter();
    const parts = adapter as unknown as Record<string, () => Promise<unknown>>;
    vi.spyOn(parts, 'fetchCloudModels').mockResolvedValue(listed);
    vi.spyOn(parts, 'withShownModelFacts').mockResolvedValue(listed);
    vi.spyOn(parts, 'fetchPublicCatalog').mockResolvedValue([]);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const models = await adapter.syncModels({
      apiKey: 'made-up',
      baseUrl: 'http://ollama.invalid',
      catalogMaxModels: set,
    } as never);

    expect(models).toHaveLength(kept);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`${String(405 - kept)} of 405 models left out`),
    );
  });
});
