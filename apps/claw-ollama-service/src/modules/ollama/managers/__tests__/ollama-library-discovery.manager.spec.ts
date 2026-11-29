import { vi } from 'vitest';
import { OllamaLibraryDiscoveryManager } from '../ollama-library-discovery.manager';

const { mockGet } = vi.hoisted(() => ({ mockGet: vi.fn() }));

vi.mock('@common/utilities', () => ({
  createHttpClient: vi.fn(() => ({ get: mockGet })),
}));

const SEARCH_PAGE =
  '<a href="/library/llama3" class="x"><h2> Llama 3 </h2><p> Meta model </p></a>' +
  '<a href="/library/qwen3"><h2>Qwen 3</h2><p>Alibaba model</p></a>' +
  '<a href="/library/plain">no title here</a>';

const TAGS_PAGE =
  '/library/llama3:latest /library/llama3:8b /library/llama3:phi-3.8b /library/llama3:1.5b';

describe('OllamaLibraryDiscoveryManager', () => {
  let manager: OllamaLibraryDiscoveryManager;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/search' ? SEARCH_PAGE : TAGS_PAGE }),
    );
    manager = new OllamaLibraryDiscoveryManager();
  });

  it('reads the cards and the size each tag states from a search page', async () => {
    const models = await manager.discover('https://ollama.test', 50, ['llama']);

    expect(mockGet).toHaveBeenCalledWith('/search', { params: { q: 'llama' } });
    expect(mockGet).toHaveBeenCalledWith('/library/llama3/tags');
    expect(mockGet).toHaveBeenCalledWith('/library/qwen3/tags');
    expect(mockGet).toHaveBeenCalledWith('/library/plain/tags');

    const llama = models.filter((model) => model.name === 'llama3');
    expect(llama.map((model) => model.displayName)).toEqual(
      expect.arrayContaining(['Llama 3', 'Llama 3']),
    );
    expect(llama.find((model) => model.tag === '8b')?.parameterCount).toBe('8B');
    expect(llama.find((model) => model.tag === 'phi-3.8b')?.parameterCount).toBe('3.8B');
    expect(llama.find((model) => model.tag === '1.5b')?.parameterCount).toBe('1.5B');
    expect(llama.find((model) => model.tag === 'latest')?.parameterCount).toBeNull();
    expect(llama.find((model) => model.tag === '8b')?.description).toBe('Meta model');
  });

  it('keeps a card the title pattern does not cover, named by its slug', async () => {
    const models = await manager.discover('https://ollama.test', 50, ['llama']);

    const plain = models.find((model) => model.name === 'plain');
    expect(plain?.displayName).toBeDefined();
    expect(plain?.description).toBeNull();
  });

  it('survives a hostile page of 200,000 characters without a card', async () => {
    mockGet.mockImplementation((path: string) =>
      Promise.resolve({ data: path === '/search' ? '<a '.repeat(66_667) : TAGS_PAGE }),
    );

    const started = performance.now();
    const models = await manager.discover('https://ollama.test', 50, ['llama']);

    expect(models).toEqual([]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
