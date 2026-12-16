import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { NarrationKind } from '../../../../common/enums/narration-kind.enum';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { ChatMessagesService } from '../chat-messages.service';

const RUN = { id: 'run-1', bundle: { toolsUsed: [], helperModels: [], items: [], warnings: [] } };

type Dto = { content: string; researchMode?: ResearchMode; fileIds?: string[] };
type Internals = {
  runResearchIfRequested: (
    userId: string,
    token: string,
    dto: Dto,
    threadId: string,
    provider: string | undefined,
    model: string | undefined,
  ) => Promise<unknown>;
};

const voiceNote = (extractedText: string | null, status = 'READY'): unknown => ({
  id: 'file-1',
  filename: 'voice.webm',
  mimeType: 'audio/webm',
  extractedText,
  ingestionStatus: status,
});

/** A turn that carries only a voice note, the shape that skipped research in production (2026-12-16). */
describe('research on a voice-note-only turn', () => {
  let orchestratorRun: ReturnType<typeof vi.fn>;
  let append: ReturnType<typeof vi.fn>;
  let textOnly: ReturnType<typeof vi.fn>;
  let service: Internals;

  const send = (dto: Dto): Promise<unknown> =>
    service.runResearchIfRequested('user-1', 'token', dto, 'thread-1', undefined, undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      RESEARCH_SERVICE_URL: 'http://research.test',
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    } as unknown as ReturnType<typeof AppConfig.get>);
    orchestratorRun = vi.fn().mockResolvedValue(RUN);
    append = vi.fn().mockResolvedValue(undefined);
    textOnly = vi.fn().mockResolvedValue([]);
    const ctor = ChatMessagesService as unknown as new (...args: unknown[]) => ChatMessagesService;
    const args: unknown[] = new Array(23).fill({});
    args[14] = {
      emitResearchStarted: vi.fn(),
      emitResearchCompleted: vi.fn(),
      emitResearchFailed: vi.fn(),
    };
    args[18] = { hasResearchAccess: vi.fn().mockResolvedValue(true) };
    args[20] = {
      run: orchestratorRun,
      narratePagesRead: vi.fn(),
      confirmsPlatformQuestion: vi.fn().mockResolvedValue(false),
    };
    args[21] = { reset: vi.fn(), append, read: vi.fn().mockResolvedValue([]) };
    args[22] = { textOnly };
    service = new ctor(...args) as unknown as Internals;
  });

  it('researches the English transcript when nothing was typed', async () => {
    textOnly.mockResolvedValue([voiceNote('What is the price of gold today?')]);
    await send({ content: '', researchMode: ResearchMode.AUTO, fileIds: ['file-1'] });
    expect(orchestratorRun).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'What is the price of gold today?' }),
    );
    expect(append).not.toHaveBeenCalled();
  });

  it('researches an Arabic transcript the same way', async () => {
    const spoken = 'ما هو سعر الذهب اليوم؟';
    textOnly.mockResolvedValue([voiceNote(spoken)]);
    await send({ content: ' ', researchMode: ResearchMode.AUTO, fileIds: ['file-1'] });
    expect(orchestratorRun).toHaveBeenCalledWith(expect.objectContaining({ intent: spoken }));
  });

  it('treats a punctuation-only text as nothing typed', async () => {
    textOnly.mockResolvedValue([voiceNote('look up the weather in Cairo')]);
    await send({ content: '.', researchMode: ResearchMode.AUTO, fileIds: ['file-1'] });
    expect(orchestratorRun).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'look up the weather in Cairo' }),
    );
  });

  it('lets typed text win and does not read the transcript', async () => {
    textOnly.mockResolvedValue([voiceNote('something else entirely')]);
    await send({ content: 'Search now', researchMode: ResearchMode.AUTO, fileIds: ['file-1'] });
    expect(orchestratorRun).toHaveBeenCalledWith(expect.objectContaining({ intent: 'Search now' }));
    expect(orchestratorRun).not.toHaveBeenCalledWith(
      expect.objectContaining({ intent: expect.stringContaining('something else') }),
    );
  });

  it('does nothing when research is off, even with a transcript', async () => {
    textOnly.mockResolvedValue([voiceNote('search the web for gold')]);
    await expect(
      send({ content: '', researchMode: ResearchMode.NONE, fileIds: ['file-1'] }),
    ).resolves.toBeNull();
    await expect(send({ content: '', fileIds: ['file-1'] })).resolves.toBeNull();
    expect(orchestratorRun).not.toHaveBeenCalled();
    expect(textOnly).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
  });

  it('says research did not run when the transcript is still a placeholder', async () => {
    textOnly.mockResolvedValue([voiceNote('[Audio file: voice.webm]', 'PENDING')]);
    await expect(
      send({ content: '', researchMode: ResearchMode.SEARCH_EXTRACT, fileIds: ['file-1'] }),
    ).resolves.toBeNull();
    expect(orchestratorRun).not.toHaveBeenCalled();
    expect(append).toHaveBeenCalledWith('thread-1', { kind: NarrationKind.RESEARCH_FAILED });
  });

  it('does not crash and says so when the transcript cannot be read', async () => {
    textOnly.mockRejectedValue(new Error('file-service down'));
    await expect(
      send({ content: '', researchMode: ResearchMode.SEARCH_EXTRACT, fileIds: ['file-1'] }),
    ).resolves.toBeNull();
    expect(append).toHaveBeenCalledWith('thread-1', { kind: NarrationKind.RESEARCH_FAILED });
  });
});
