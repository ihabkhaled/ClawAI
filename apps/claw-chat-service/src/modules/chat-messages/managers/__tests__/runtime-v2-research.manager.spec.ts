import { type Mock, vi } from 'vitest';

import { NarrationKind } from '../../../../common/enums/narration-kind.enum';
import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { RuntimeRunStoppedException } from '../../../../common/errors';
import { currentLocalOnlyTurn } from '../../utilities/local-only-turn.utility';
import { RuntimeV2ResearchManager } from '../runtime-v2-research.manager';

/** The research a run stored is run once, before the first model turn, through the ordinary chat path. */
const binding = {
  ownerId: 'owner_1',
  threadId: 'thread_1',
  messageId: 'message_1',
  runId: 'run_1',
  provider: 'OPENAI',
  model: 'gpt-4o',
} as never;
const manual = { routingMode: 'MANUAL_MODEL' } as never;
const page = { url: 'https://example.com/a', title: 'A', snippet: 'text' };
const researchRun = (items: unknown[] = [page]) => ({
  id: 'research_1',
  workflow: 'SEARCH',
  bundle: { items },
});

type World = {
  metadata: Record<string, unknown>;
  runResearchForIntent: Mock;
  updateMetadata: Mock;
  append: Mock;
  hasResearchAccess: Mock;
  hasRunEnded: Mock;
  report: Mock;
  register: Mock;
  release: Mock;
  getController: Mock;
  manager: RuntimeV2ResearchManager;
};

function world(
  metadata: Record<string, unknown>,
  options: { content?: string; runStop?: unknown } = {},
): World {
  const runResearchForIntent = vi.fn().mockResolvedValue(researchRun());
  const updateMetadata = vi.fn().mockResolvedValue(undefined);
  const append = vi.fn().mockResolvedValue(undefined);
  const hasResearchAccess = vi.fn().mockResolvedValue(true);
  const hasRunEnded = vi.fn().mockResolvedValue(false);
  const report = vi.fn().mockResolvedValue(undefined);
  const register = vi.fn(() => new AbortController());
  const release = vi.fn();
  const getController = vi.fn();
  const manager = new RuntimeV2ResearchManager(
    {
      get: () => ({
        runResearchForIntent,
        keepsOffTheWeb: vi.fn().mockResolvedValue(false),
        buildResearchMetadata: (run: { id: string; workflow: string; bundle: unknown }) => ({
          research: { runId: run.id, mode: run.workflow, bundle: run.bundle },
        }),
      }),
    } as never,
    {
      findById: vi.fn().mockResolvedValue({
        id: 'message_1',
        content: options.content ?? 'What is the newest Node release?',
        metadata,
      }),
      updateMetadata,
    } as never,
    { hasRunEnded } as never,
    { hasResearchAccess } as never,
    { append } as never,
    { getController, register, release } as never,
    { findById: vi.fn() } as never,
    options.runStop as never,
    { report } as never,
  );
  return {
    metadata,
    runResearchForIntent,
    updateMetadata,
    append,
    hasResearchAccess,
    hasRunEnded,
    report,
    register,
    release,
    getController,
    manager,
  };
}
const stored = (mode: ResearchMode) => ({
  researchMode: mode,
  readOnly: true,
  runtimeV2: { runId: 'run_1' },
});
const saved = (w: World): Record<string, unknown> => w.updateMetadata.mock.calls[0]?.[1] as never;

describe('RuntimeV2ResearchManager', () => {
  it.each([ResearchMode.SEARCH, ResearchMode.SEARCH_FETCH, ResearchMode.AUTO])(
    'runs %s through the ordinary research path and keeps the evidence on the message',
    async (mode) => {
      const w = world({ ...stored(mode), researchProviderId: 'provider_1', fileIds: ['file_1'] });

      await w.manager.run(binding, manual, null);

      expect(w.runResearchForIntent).toHaveBeenCalledWith(
        'owner_1',
        expect.any(String),
        'thread_1',
        'What is the newest Node release?',
        {
          mode,
          providerId: 'provider_1',
          forcedProvider: 'OPENAI',
          forcedModel: 'gpt-4o',
          fileIds: ['file_1'],
        },
      );
      expect(saved(w)).toMatchObject({
        runtimeV2: { runId: 'run_1' },
        fileIds: ['file_1'],
        research: { runId: 'research_1', mode: 'SEARCH', bundle: { items: [page] } },
        runtimeV2Research: 'done',
      });
      expect(w.report).toHaveBeenCalledWith(expect.objectContaining({ researchMode: mode }));
    },
  );

  it.each([{}, { researchMode: 'NONE' }, { researchMode: 'DEEP_RESEARCH' }, { researchMode: 7 }])(
    'does nothing for %o, as before',
    async (metadata) => {
      const w = world(metadata);

      await w.manager.run(binding, manual, null);

      expect(w.runResearchForIntent).not.toHaveBeenCalled();
      expect(w.updateMetadata).not.toHaveBeenCalled();
      expect(w.hasResearchAccess).not.toHaveBeenCalled();
    },
  );

  // Web text must never reach a run that can change files: the installed agent edits without a question in auto-edit.
  it.each([
    [ResearchMode.SEARCH, undefined],
    [ResearchMode.SEARCH_FETCH, false],
    [ResearchMode.SEARCH_EXTRACT, 'true'],
  ])('keeps the web out of a run that can write (%s, readOnly %o)', async (mode, readOnly) => {
    const w = world({ researchMode: mode, ...(readOnly === undefined ? {} : { readOnly }) });

    await w.manager.run(binding, manual, null);

    expect(w.runResearchForIntent).not.toHaveBeenCalled();
    expect(saved(w)).toMatchObject({ runtimeV2Research: 'withheld' });
    expect(saved(w)).not.toHaveProperty('research');
    expect(w.append).toHaveBeenCalledWith('thread_1', { kind: NarrationKind.RESEARCH_FAILED });
  });

  it('says nothing when AUTO is on for a run that can write', async () => {
    const w = world({ researchMode: ResearchMode.AUTO });

    await w.manager.run(binding, manual, null);

    expect(w.runResearchForIntent).not.toHaveBeenCalled();
    expect(saved(w)).toMatchObject({ runtimeV2Research: 'not-needed' });
    expect(w.append).not.toHaveBeenCalled();
  });

  it('leaves the Stop key of a turn that took the thread over meanwhile', async () => {
    const runStop = {
      guard: async (_bound: unknown, call: (signal: AbortSignal) => Promise<unknown>) =>
        call(new AbortController().signal),
    };
    const w = world(stored(ResearchMode.SEARCH), { runStop });
    const mine = new AbortController();
    const theirs = new AbortController();
    let current: AbortController | undefined;
    w.register.mockImplementation(() => {
      current = mine;
      return mine;
    });
    w.getController.mockImplementation(() => current);
    w.runResearchForIntent.mockImplementation(async () => {
      current = theirs;
      return researchRun();
    });

    await w.manager.run(binding, manual, null);

    expect(w.release).not.toHaveBeenCalled();
  });

  it('never researches a run twice', async () => {
    const w = world({ ...stored(ResearchMode.SEARCH), runtimeV2Research: 'done' });

    await w.manager.run(binding, manual, null);

    expect(w.runResearchForIntent).not.toHaveBeenCalled();
  });

  it('does not search a prompt with nothing typed', async () => {
    const w = world(stored(ResearchMode.SEARCH), { content: '.' });

    await w.manager.run(binding, manual, null);

    expect(w.runResearchForIntent).not.toHaveBeenCalled();
  });

  it('searches nothing for a plan that no longer allows research, and says so', async () => {
    const w = world(stored(ResearchMode.SEARCH));
    w.hasResearchAccess.mockResolvedValue(false);

    await w.manager.run(binding, manual, null);

    expect(w.runResearchForIntent).not.toHaveBeenCalled();
    expect(saved(w)).toMatchObject({ runtimeV2Research: 'failed' });
    expect(w.append).toHaveBeenCalledWith('thread_1', { kind: NarrationKind.RESEARCH_FAILED });
  });

  it.each([
    ['throws', (mock: Mock) => mock.mockRejectedValue(new Error('down'))],
    ['answers nothing', (mock: Mock) => mock.mockResolvedValue(null)],
    ['finds no page', (mock: Mock) => mock.mockResolvedValue(researchRun([]))],
  ])('goes on and says it failed when research %s', async (_name, arrange) => {
    const w = world(stored(ResearchMode.SEARCH));
    arrange(w.runResearchForIntent);

    await expect(w.manager.run(binding, manual, null)).resolves.toBeUndefined();

    expect(saved(w)).toMatchObject({ runtimeV2Research: 'failed' });
    expect(w.append).toHaveBeenCalledWith('thread_1', { kind: NarrationKind.RESEARCH_FAILED });
  });

  it('does not call it a failure when AUTO decides the web is not needed', async () => {
    const w = world(stored(ResearchMode.AUTO));
    w.runResearchForIntent.mockResolvedValue(null);

    await w.manager.run(binding, manual, null);

    expect(saved(w)).toMatchObject({ runtimeV2Research: 'not-needed' });
    expect(w.append).not.toHaveBeenCalled();
  });

  it('asks only local models on a local-only thread, and names no model the user did not pick', async () => {
    const w = world(stored(ResearchMode.SEARCH));
    let scoped = false;
    w.runResearchForIntent.mockImplementation(async () => {
      scoped = currentLocalOnlyTurn() !== undefined;
      return researchRun();
    });

    await w.manager.run(binding, { routingMode: 'AUTO' } as never, 'LOCAL_ONLY');

    expect(scoped).toBe(true);
    expect(w.runResearchForIntent.mock.calls[0]?.[4]).toMatchObject({ forcedModel: undefined });
  });

  it('writes nothing when the run ended while research was running', async () => {
    const w = world(stored(ResearchMode.SEARCH));
    w.hasRunEnded.mockResolvedValue(true);

    await expect(w.manager.run(binding, manual, null)).rejects.toBeInstanceOf(
      RuntimeRunStoppedException,
    );

    expect(w.updateMetadata).not.toHaveBeenCalled();
  });

  it("stops at once on the run's cancel and stops the research rounds", async () => {
    const runController = new AbortController();
    const threadController = new AbortController();
    const runStop = {
      guard: async (_bound: unknown, call: (signal: AbortSignal) => Promise<unknown>) =>
        call(runController.signal),
    };
    const w = world(stored(ResearchMode.SEARCH), { runStop });
    w.register.mockReturnValue(threadController);
    w.getController.mockReturnValueOnce(undefined).mockReturnValue(threadController);
    w.runResearchForIntent.mockImplementation(() => new Promise(vi.fn()));

    const running = w.manager.run(binding, manual, null);
    await vi.waitFor(() => expect(w.runResearchForIntent).toHaveBeenCalled());
    runController.abort();

    await expect(running).rejects.toBeInstanceOf(RuntimeRunStoppedException);
    expect(threadController.signal.aborted).toBe(true);
    expect(w.release).toHaveBeenCalledWith('thread_1');
    expect(w.updateMetadata).not.toHaveBeenCalled();
  });
});
