import { type Mock, vi } from 'vitest';

import { MemorySensitivity, MemoryType } from '../../../generated/prisma';
import { resetCircuits } from '../../../common/utilities';
import { httpRequest } from '../../../common/utilities/http-client.utility';
import { MemoryExtractionManager } from '../managers/memory-extraction.manager';
import { MemorySensitivityManager } from '../managers/memory-sensitivity.manager';

vi.mock('../../../common/utilities/http-client.utility', () => ({ httpRequest: vi.fn() }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: (): Record<string, string> => ({
      OLLAMA_SERVICE_URL: 'http://ollama-service:4008',
      MEMORY_EXTRACTION_MODEL: 'qwen3:1.7b',
      MEMORY_SENSITIVITY_MODEL: 'qwen3:1.7b',
      INTER_SERVICE_AUTH_TOKEN: 'inter-service-token-for-memory-spec',
    }),
  },
}));

const mockedHttpRequest = httpRequest as unknown as Mock;

function reply(text: string): { ok: true; status: 200; data: { response: string } } {
  return { ok: true, status: 200, data: { response: text } };
}

// Both replies come from a model, so their length is the model's to choose. The regexes that cut
// the JSON out of them were quadratic on an opener with no closer (2026-11-29 ReDoS triage).
describe('memory managers read a model reply in linear time', () => {
  beforeEach(() => {
    mockedHttpRequest.mockReset();
    resetCircuits();
  });

  it('extraction still reads an array wrapped in prose', async () => {
    mockedHttpRequest.mockResolvedValueOnce(
      reply('Sure:\n[{"type":"FACT","content":"User keeps bees"}]\nThat is all.'),
    );
    const memories = await new MemoryExtractionManager().extract('I keep bees', 'Nice!');
    expect(memories).toEqual([{ type: MemoryType.FACT, content: 'User keeps bees' }]);
  });

  it('extraction answers [] for 200,000 brackets with no closer, under 500 ms', async () => {
    mockedHttpRequest.mockResolvedValueOnce(reply('['.repeat(200_000)));
    const started = performance.now();
    const memories = await new MemoryExtractionManager().extract('hello', 'world');
    expect(performance.now() - started).toBeLessThan(500);
    expect(memories).toEqual([]);
  });

  it('the classifier still reads the first object in its reply', async () => {
    mockedHttpRequest.mockResolvedValueOnce(
      reply('verdict {"verdict":"SENSITIVE","confidence":0.8,"reason":"health"} trailing {}'),
    );
    const verdict = await new MemorySensitivityManager().classifyWithOllama('my plain notes');
    expect(verdict).toEqual({
      verdict: MemorySensitivity.SENSITIVE,
      confidence: 0.8,
      reason: 'health',
      redactedPreview: null,
    });
  });

  it('the classifier falls back for 200,000 braces with no closer, under 500 ms', async () => {
    mockedHttpRequest.mockResolvedValueOnce(reply('{'.repeat(200_000)));
    const started = performance.now();
    const verdict = await new MemorySensitivityManager().classifyWithOllama('my plain notes');
    expect(performance.now() - started).toBeLessThan(500);
    expect(verdict.verdict).toBe(MemorySensitivity.NORMAL);
  });
});
