import { describe, expect, it, vi } from 'vitest';

import { ProviderSelectionMode } from '../../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import type { ResearchEvidenceStoreService } from '../../services/research-evidence-store.service';
import { ResearchManager } from '../research.manager';
import type { MediaSpeechService } from '../../../media/services/media-speech.service';
import type { SpeechRunInput } from '../../../media/types/media-speech.types';
import type { ExecuteResearchDto } from '../../dto/execute-research.dto';
import type { EvidenceBundle, EvidenceItem } from '../../types/evidence-bundle.types';

const RECORDING = 'https://media.example.org/talks/session.mp3';
const PAGE = 'https://example.org/notes';

const transcript: EvidenceItem = {
  id: 'speech-1',
  title: 'Transcript: session.mp3',
  url: RECORDING,
  snippet: 'Automatic transcript\n[0:12] Egypt annual inflation rate in October was 24.1 percent.',
  source: 'fetch',
  providerKind: null,
  publishedAt: null,
  fetchedAt: '2026-12-01T00:00:00.000Z',
  confidence: 1,
  fetchStatus: 'OK',
  media: {
    kind: 'speech',
    language: 'en',
    host: 'media.example.org',
    segments: [{ startSec: 12, text: 'Egypt annual inflation rate in October was 24.1 percent.' }],
  },
};

function harness() {
  const runs = {
    create: vi.fn(async () => ({ id: 'run-1' })),
    update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
  };
  const search = {
    execute: vi.fn(async () => ({
      providerId: 'p1',
      providerName: 'Ollama Web',
      providerKind: SearchProviderKind.OLLAMA_WEB,
      selectionMode: ProviderSelectionMode.AUTO,
      fallbackUsed: false,
      providers: [],
      attemptedProviders: ['Ollama Web'],
      results: [],
      warnings: [],
    })),
  };
  const fetchPage = vi.fn(async (_userId: string, dto: { url: string }) => ({
    url: dto.url,
    finalUrl: dto.url,
    title: 'Notes',
    content: 'Notes about the session.',
    links: [],
    byteSize: 24,
    cacheHit: false,
  }));
  const crawl = vi.fn(async () => []);
  const analyze = vi.fn(() => []);
  const speech = {
    start: vi.fn((input: SpeechRunInput) => ({
      claimed: true,
      pageUrls: input.writtenUrls.filter((url) => url !== RECORDING),
      collect: vi.fn(async () => ({
        item: { ...transcript },
        warnings: ['The audio or video you linked from media.example.org was transcribed.'],
        toolsUsed: ['media:speech_to_text'],
      })),
    })),
  };
  const manager = new ResearchManager(
    runs as never,
    search as never,
    { fetchPage } as never,
    {} as never,
    { reserve: vi.fn(), settle: vi.fn() } as never,
    { crawl } as never,
    { analyze } as never,
    {} as never,
    { persistInBackground: vi.fn() } as unknown as ResearchEvidenceStoreService,
    undefined,
    undefined,
    speech as unknown as MediaSpeechService,
  );
  return { manager, runs, fetchPage, crawl, analyze, speech };
}

const bundleOf = (run: unknown): EvidenceBundle => (run as { bundle: EvidenceBundle }).bundle;

const dto = (patch: Partial<ExecuteResearchDto> = {}): ExecuteResearchDto => ({
  intent: `Compare ${RECORDING} with ${PAGE}`,
  workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
  userMediaUrls: [RECORDING],
  ...patch,
});

describe('ResearchManager with a linked recording', () => {
  it('never sends the recording to the page reader and delivers its timed transcript', async () => {
    const h = harness();
    const bundle = bundleOf(await h.manager.run('user-1', dto()));

    expect(h.fetchPage.mock.calls.map((call) => call[1].url)).toEqual([PAGE]);
    const spoken = bundle.items.find((item) => item.url === RECORDING);
    expect(spoken?.media?.segments[0]?.startSec).toBe(12);
    expect(bundle.warnings.join(' ')).toContain('was transcribed');
    expect(bundle.toolsUsed).toContain('media:speech_to_text');
    expect(h.speech.start).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', runId: 'run-1' }),
    );
  });

  it('puts a timestamp on a claim quoted from the transcript, like captions', async () => {
    const h = harness();
    const bundle = bundleOf(
      await h.manager.run(
        'user-1',
        dto({ intent: `What was Egypt annual inflation rate in October? ${RECORDING}` }),
      ),
    );
    const stamped = bundle.validation?.claims.flatMap((claim) => claim.evidence) ?? [];
    expect(stamped.some((edge) => edge.timestampSec === 12)).toBe(true);
  });

  it('crawls only the pages, and a request that is only a recording is not "a crawl with no link"', async () => {
    const h = harness();
    const bundle = bundleOf(
      await h.manager.run(
        'user-1',
        dto({ intent: `Read ${RECORDING}`, workflow: ResearchWorkflowKind.SITE_CRAWL }),
      ),
    );
    expect(h.crawl).not.toHaveBeenCalled();
    expect(bundle.items.map((item) => item.url)).toEqual([RECORDING]);
    expect(bundle.warnings.join(' ')).not.toContain('contained no URL');
    expect(h.analyze).toHaveBeenCalledWith([]);
  });
});
