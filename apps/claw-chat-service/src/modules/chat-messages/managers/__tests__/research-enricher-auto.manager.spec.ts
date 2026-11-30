import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import type { ChatStreamService } from '../../services/chat-stream.service';
import type { ResearchGateService } from '../../services/research-gate.service';
import type { ResearchGateVerdict } from '../../types/research-gate.types';
import { gatewaySearch } from '../../utilities/research-gateway.utility';
import { ResearchEnricherManager } from '../research-enricher.manager';
import type * as ResearchGatewayUtility from '../../utilities/research-gateway.utility';

vi.mock('../../utilities/research-gateway.utility', async (importOriginal) => ({
  ...(await importOriginal<typeof ResearchGatewayUtility>()),
  gatewaySearch: vi.fn(),
}));

const mockedSearch = vi.mocked(gatewaySearch);

// AUTO on Compare and the labs (rule 59, rule 67). Measured 2026-11-30 before the fix: the marker lists searched the
// web for 9 of 25 chitchat / translation / rewriting messages and missed a plain Arabic order to search.
describe('ResearchEnricherManager AUTO asks the model', () => {
  let needsWeb: ReturnType<typeof vi.fn>;
  let manager: ResearchEnricherManager;

  const verdict = (value: ResearchGateVerdict): void => {
    needsWeb.mockResolvedValue(value);
  };
  const enrich = (query: string, mode = ResearchMode.AUTO): ReturnType<typeof manager.enrich> =>
    manager.enrich({ mode, query, userAuthHeader: 'Bearer t' });

  beforeEach(() => {
    vi.clearAllMocks();
    needsWeb = vi.fn();
    mockedSearch.mockResolvedValue({
      ok: true,
      entries: [],
      providers: [],
      requestCount: 1,
    } as never);
    manager = new ResearchEnricherManager(
      { emitResearchProgress: vi.fn() } as unknown as ChatStreamService,
      { needsWeb } as unknown as ResearchGateService,
    );
  });

  it.each([
    'Translate to Arabic: The latest iPhone price was announced today.',
    'ترجم للإنجليزية: أسعار الذهب ارتفعت اليوم بشكل كبير في مصر',
    'Fix the grammar: Yesterday the stock price of Tesla have fell very much.',
  ])('does not search when the model says no, whatever the words: %s', async (query) => {
    verdict({ needsWeb: false, reason: 'translation' });

    await expect(enrich(query)).resolves.toMatchObject({ mode: ResearchMode.NONE });
    expect(needsWeb).toHaveBeenCalledWith(query);
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('searches an order the marker lists did not know', async () => {
    verdict({ needsWeb: true, reason: 'order to search' });

    await expect(enrich('دورلي على النت على سعر الدولار')).resolves.toMatchObject({
      mode: ResearchMode.SEARCH,
    });
    expect(mockedSearch).toHaveBeenCalledTimes(1);
  });

  it('keeps the marker rule only while no model answers', async () => {
    verdict({ needsWeb: false, reason: 'no classifier reachable', unanswered: true });

    await expect(enrich('what is the latest news today')).resolves.toMatchObject({
      mode: ResearchMode.SEARCH,
    });
    await expect(enrich('write me a poem')).resolves.toMatchObject({ mode: ResearchMode.NONE });
  });

  it('asks no model about a link, an empty turn or a mode the user chose', async () => {
    await enrich('summarise https://example.com/post');
    await enrich(' . ');
    await enrich('translate this', ResearchMode.SEARCH);

    expect(needsWeb).not.toHaveBeenCalled();
  });

  it('gives orchestration lanes no transcript when the model says no', async () => {
    verdict({ needsWeb: false, reason: 'chitchat' });

    await expect(
      manager.enrichForOrchestration({
        mode: ResearchMode.AUTO,
        query: "what's new with you lately?",
        userToken: 't',
        threadId: 'thread-1',
      }),
    ).resolves.toEqual({ transcript: null, systemPrompt: '' });
    expect(mockedSearch).not.toHaveBeenCalled();
  });
});
