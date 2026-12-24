import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { AssembledContext } from '../types/context.types';
import { turnAlreadySearched, turnWebSearchOff } from '../utilities/turn-web-search.utility';

// A Compare lane decides about the provider's own web search from the same two facts as normal chat: the research
// choice on the user message, and whether the run's shared research already searched.
describe('compare lane web search', () => {
  const managerWith = (fields: Record<string, unknown>): ParallelExecutionManager => {
    const manager = Object.create(ParallelExecutionManager.prototype) as ParallelExecutionManager;
    Object.assign(manager, {
      logger: new Logger('spec'),
      chatStreamService: {
        emitRequestAccepted: vi.fn(),
        emitProgressStage: vi.fn(),
        emitError: vi.fn(),
      },
      ...fields,
    });
    return manager;
  };

  const storedMetadata = async (researchMode: ResearchMode): Promise<Record<string, unknown>> => {
    const create = vi.fn().mockResolvedValue({ id: 'm-1' });
    const manager = managerWith({
      chatMessagesRepository: { create },
      executeInBackground: vi.fn().mockResolvedValue(undefined),
    });
    await manager.executeParallel(
      'user-1',
      'thread-1',
      'what is new',
      [{ provider: 'OPENAI', model: 'gpt-5.4-nano' }],
      { enabled: false, model: null },
      { enabled: false, model: null },
      undefined,
      { mode: researchMode, userToken: 'token' },
    );
    return (create.mock.calls[0]?.[0] as { metadata: Record<string, unknown> }).metadata;
  };

  const laneContextFor = async (transcript: unknown): Promise<AssembledContext> => {
    const fitLanes = vi.fn().mockRejectedValue(new Error('stop here'));
    const context = {
      threadMessages: [{ role: 'USER', metadata: { researchMode: ResearchMode.AUTO } }],
      researchEvidence: [],
      researchRequested: false,
    };
    const manager = managerWith({
      buildContext: vi.fn().mockResolvedValue({ context }),
      applyResearchEnrichment: vi.fn().mockResolvedValue({ context, transcript }),
      chatContextGateway: {
        withSearchLinks: vi.fn((input: { context: AssembledContext }) => input.context),
      },
      underRunStop: (_threadId: string, work: () => Promise<unknown>) => work(),
      fitLanes,
      storeRunFailure: vi.fn(),
    });
    const background = Reflect.get(manager, 'executeInBackground') as (
      ...args: unknown[]
    ) => Promise<void>;
    await background.call(
      manager,
      'user-1',
      'thread-1',
      'group-1',
      'what is new',
      [{ provider: 'OPENAI', model: 'gpt-5.4-nano' }],
      { enabled: false },
      { enabled: false },
    );
    return fitLanes.mock.calls[0]?.[1] as AssembledContext;
  };

  it('keeps the web allowed when the comparison was sent with research on', async () => {
    const metadata = await storedMetadata(ResearchMode.AUTO);

    expect(metadata['researchMode']).toBe(ResearchMode.AUTO);
    const context = { threadMessages: [{ role: 'USER', metadata }] } as unknown as AssembledContext;
    expect(turnWebSearchOff(context)).toBe(false);
  });

  it('stores nothing for research off', async () => {
    expect(await storedMetadata(ResearchMode.NONE)).not.toHaveProperty('researchMode');
  });

  it('does not let a lane search again after the shared research searched', async () => {
    const lane = await laneContextFor({ sources: [], warnings: [] });

    expect(turnAlreadySearched(lane)).toBe(true);
  });

  it('lets a lane search when the shared research decided not to', async () => {
    const lane = await laneContextFor(null);

    expect(turnAlreadySearched(lane)).toBe(false);
  });
});
