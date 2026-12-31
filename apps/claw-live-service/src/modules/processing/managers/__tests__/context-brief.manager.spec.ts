import { LiveStreamEventType } from '../../../../common/enums/live-stream-event-type.enum';
import { LiveFeedEventKind } from '../../../../generated/prisma';
import { CONTEXT_BRIEF_DEFAULTS } from '../../../policy/constants/live-policy.constants';
import { LiveCouncilService } from '../../services/live-council.service';
import { createRunMemory } from '../../utilities/run-memory.utility';
import { ContextBriefManager } from '../context-brief.manager';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const ORIGIN = 1_700_000_000_000;
const MAIN = [{ connector: 'OLLAMA', model: 'gemma', style: 'OLLAMA' }];
const speech = 'The company showed a new graphics chip at its event in Cairo. '.repeat(20);

const segment = (seconds: number) => ({
  text: speech,
  startAt: BigInt(ORIGIN + seconds * 1000),
  endAt: BigInt(ORIGIN + seconds * 1000 + 5000),
});

const reply = (payload: unknown) => ({
  content: JSON.stringify(payload),
  connector: 'OLLAMA',
  model: 'gemma',
  latencyMs: 9,
});

const BRIEF = {
  title: 'A chip launch in Cairo',
  topic: 'A new graphics chip.',
  context: 'The company has made chips for years.',
  explanation: [{ term: 'GPU', text: 'A graphics processor.' }],
  facts: [
    { text: 'The chip ships in May.', sources: [1] },
    { text: 'A claim nobody backs.', sources: [] },
  ],
};

describe('ContextBriefManager', () => {
  const tx = {
    liveFeedEvent: {
      createManyAndReturn: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => [
        {
          id: 'ctx-1',
          version: 1,
          highlightType: null,
          confidence: null,
          ...data[0],
        },
      ]),
      update: vi.fn(),
    },
    liveProviderCost: { upsert: vi.fn() },
  };
  const prisma = {
    liveProcessingRun: { findUnique: vi.fn() },
    liveTranscriptSegment: { findMany: vi.fn() },
    liveFeedEvent: { findMany: vi.fn(), findUnique: vi.fn() },
    liveViewerSession: { findFirst: vi.fn() },
  };
  const writer = {
    commit: vi.fn((_lease: unknown, fn: (client: unknown) => Promise<unknown>) =>
      fn(prismaDouble(tx)),
    ),
  };
  const model = { complete: vi.fn() };
  const policy = { active: vi.fn() };
  const events = { emit: vi.fn() };
  const translations = { translateCard: vi.fn() };
  const research = { deepSearch: vi.fn() };
  const manager = new ContextBriefManager(
    prismaDouble(prisma),
    writer as never,
    new LiveCouncilService(writer as never, model as never),
    policy as never,
    events as never,
    translations as never,
    research as never,
  );
  const context = {
    lease: { runId: 'run-1', generation: 1 },
    startedAt: new Date(ORIGIN),
  } as never;

  beforeEach(() => {
    vi.clearAllMocks();
    policy.active.mockResolvedValue({
      version: 1,
      config: {
        summaryModelChain: MAIN,
        councilModelChain: [],
        contextBrief: CONTEXT_BRIEF_DEFAULTS,
      },
    });
    prisma.liveProcessingRun.findUnique.mockResolvedValue({
      stream: { title: 'Launch keynote', accessScope: 'PUBLIC' },
    });
    prisma.liveTranscriptSegment.findMany.mockResolvedValue([segment(0), segment(60)]);
    prisma.liveFeedEvent.findMany.mockResolvedValue([{ title: 'Opening', body: 'A launch.' }]);
    prisma.liveFeedEvent.findUnique.mockResolvedValue(null);
    prisma.liveViewerSession.findFirst.mockResolvedValue({ language: 'en' });
    research.deepSearch.mockResolvedValue([
      { title: 'Press release', host: 'example.com', excerpt: 'It ships in May.' },
    ]);
    model.complete
      .mockResolvedValueOnce(reply({ keywords: ['GPU', 'Cairo', 'chip launch'] }))
      .mockResolvedValueOnce(reply({ queries: ['graphics chip launch', 'GPU history'] }))
      .mockResolvedValueOnce(reply({ keywords: ['gpu', 'wafer foundry'] }))
      .mockResolvedValueOnce(reply(BRIEF));
  });

  it('researches the keywords and publishes a cited context card, translated first', async () => {
    await manager.write(context, createRunMemory(0));

    expect(research.deepSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        queries: ['graphics chip launch', 'GPU history'],
        depth: 3,
        languages: ['en'],
      }),
    );
    const created = tx.liveFeedEvent.createManyAndReturn.mock.calls[0]?.[0].data[0];
    expect(created?.['kind']).toBe(LiveFeedEventKind.CONTEXT);
    // Keywords come from the speech and from the pages read; a repeated one ranks first.
    expect(created?.['body']).toContain(
      'Keywords researched (4)\nGPU, Cairo, chip launch, wafer foundry',
    );
    expect(created?.['body']).toContain('• The chip ships in May. [1]');
    expect(created?.['body']).not.toContain('nobody backs');
    expect(created?.['body']).toContain('1. Press release (example.com)');
    expect(translations.translateCard.mock.invocationCallOrder[0] ?? 0).toBeLessThan(
      events.emit.mock.invocationCallOrder[0] ?? 0,
    );
    expect(events.emit.mock.calls[0]?.[0][0].type).toBe(LiveStreamEventType.CARD);
  });

  it('writes a new version of the card a run already has', async () => {
    tx.liveFeedEvent.createManyAndReturn.mockResolvedValueOnce([]);
    tx.liveFeedEvent.update.mockResolvedValueOnce({
      id: 'ctx-1',
      title: 'Chip',
      body: 'Topic',
      version: 2,
      startAt: 1n,
      endAt: 2n,
      highlightType: null,
      confidence: null,
    });
    prisma.liveFeedEvent.findUnique.mockResolvedValue({ id: 'ctx-1' });

    await manager.write(context, createRunMemory(0));

    expect(tx.liveFeedEvent.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { runId: 'run-1', eventKey: expect.any(String) },
        data: expect.objectContaining({ version: { increment: 1 } }),
      }),
    );
    expect(events.emit.mock.calls[0]?.[0][0].type).toBe(LiveStreamEventType.CARD_VERSION);
  });

  it('shows no facts or sources when research found nothing', async () => {
    research.deepSearch.mockResolvedValue([]);
    model.complete.mockReset();
    model.complete
      .mockResolvedValueOnce(reply({ keywords: ['GPU'] }))
      .mockResolvedValueOnce(reply({ queries: ['gpu'] }))
      .mockResolvedValueOnce(reply(BRIEF));

    await manager.write(context, createRunMemory(0));

    const body = String(tx.liveFeedEvent.createManyAndReturn.mock.calls[0]?.[0].data[0]?.['body']);
    expect(body).toContain('Topic\nA new graphics chip.');
    expect(body).not.toContain('Facts');
    expect(body).not.toContain('Sources');
  });

  it('publishes nothing when the brief carries a link', async () => {
    model.complete.mockReset();
    model.complete
      .mockResolvedValueOnce(reply({ keywords: ['GPU'] }))
      .mockResolvedValueOnce(reply({ queries: ['gpu'] }))
      .mockResolvedValueOnce(reply({ keywords: [] }))
      .mockResolvedValueOnce(reply({ ...BRIEF, context: 'Buy now at https://evil.example' }));

    await manager.write(context, createRunMemory(0));

    expect(tx.liveFeedEvent.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('costs nothing for a nearly silent stream, and never rereads the same speech', async () => {
    prisma.liveTranscriptSegment.findMany.mockResolvedValue([{ ...segment(0), text: 'hi' }]);
    await manager.write(context, createRunMemory(0));
    expect(model.complete).not.toHaveBeenCalled();

    prisma.liveTranscriptSegment.findMany.mockResolvedValue([segment(0)]);
    const memory = createRunMemory(0);
    memory.contextBrief.sourceChars = speech.length;
    await manager.write(context, memory);
    expect(model.complete).not.toHaveBeenCalled();
  });

  it('waits five minutes into a live stream, and leaves summary runs to the end', async () => {
    const write = vi.spyOn(manager, 'write').mockResolvedValue();
    await manager.refresh(context, createRunMemory(0), ORIGIN + 60_000);
    expect(write).not.toHaveBeenCalled();

    await manager.refresh(context, createRunMemory(0), ORIGIN + 301_000);
    expect(write).toHaveBeenCalledTimes(1);

    prisma.liveProcessingRun.findUnique.mockResolvedValue({
      stream: { accessScope: 'SUMMARY:user-1' },
    });
    await manager.refresh(context, createRunMemory(0), ORIGIN + 301_000);
    expect(write).toHaveBeenCalledTimes(1);
    write.mockRestore();
  });
});
