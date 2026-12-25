import { describe, expect, it } from 'vitest';

import { isCostFreeRuntimeProvider } from '../payg-metering.utility';

describe('isCostFreeRuntimeProvider: a model bought credit never carries past a window', () => {
  it.each(['local-ollama', 'LLAMACPP', 'LOCAL'])('%s is local', (provider) => {
    expect(isCostFreeRuntimeProvider(provider)).toBe(true);
  });

  it.each(['OLLAMA', 'OPENAI', 'GEMINI'])('%s is paid by credit', (provider) => {
    expect(isCostFreeRuntimeProvider(provider)).toBe(false);
  });
});
