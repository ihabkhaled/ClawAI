import { vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { PAYG_WORKFLOW_COMPARE_LANE } from '../../constants/payg.constants';
import {
  SEARCH_CONTINUATION_NOTE_EMPTY,
  SEARCH_CONTINUATION_NOTE_FOUND,
  SEARCH_CONTINUATION_NOTE_OFF,
} from '../../constants/search-continuation.constants';
import type { AccessControlService } from '../../services/access-control.service';
import type { AssembledContext } from '../../types/context.types';
import type { LlmResponse } from '../../types/execution.types';
import type {
  SurfacePromisedSearchRequest,
  SurfacePromisedSearchRun,
} from '../../types/surface-promised-search.types';
import { bindLabRunStop, runAsLabRun } from '../../utilities/lab-run.utility';
import type { ResearchEnricherManager } from '../research-enricher.manager';
import type { SearchContinuationManager } from '../search-continuation.manager';
import { SurfacePromisedSearchManager } from '../surface-promised-search.manager';
import { ParallelExecutionManager } from '../parallel-execution.manager';
import { ConsensusExecutionManager } from '../consensus-execution.manager';

// 2026-11-30: Compare and Consensus stored "I will search for that" as the answer. Like normal chat (ADR-227),
// the promised search now runs when the run was sent with research on and the plan has it, once, and the model
// answers again; otherwise it is told the web is off.

const PROMISE: LlmResponse = {
  content: 'I will search for the latest figures now.',
  provider: 'OPENAI',
  model: 'gpt-5-mini',
  latencyMs: 5,
  usedFallback: false,
};
const ANSWER: LlmResponse = { ...PROMISE, content: 'The figures are 42 [1].' };

const context = {
  userId: 'u1',
  systemPrompt: null,
  threadMessages: [{ role: 'USER', content: 'latest figures?' }],
} as unknown as AssembledContext;

describe('SurfacePromisedSearchManager', () => {
  const inspect = vi.fn();
  const enrich = vi.fn();
  const hasResearchAccess = vi.fn();
  const manager = new SurfacePromisedSearchManager(
    { inspect } as unknown as SearchContinuationManager,
    { enrich } as unknown as ResearchEnricherManager,
    { hasResearchAccess } as unknown as AccessControlService,
  );

  const run = (overrides: Partial<SurfacePromisedSearchRun> = {}): SurfacePromisedSearchRun => ({
    userId: 'u1',
    threadId: 'thread-1',
    request: 'latest figures?',
    researchMode: ResearchMode.AUTO,
    userToken: 'token',
    searches: new Map(),
    ...overrides,
  });

  const finish = (
    again: (ctx: AssembledContext) => Promise<LlmResponse>,
    settings: SurfacePromisedSearchRun = run(),
    response: LlmResponse = PROMISE,
  ): Promise<LlmResponse> => manager.finish({ response, context, run: settings, again });

  const noteOf = (call: unknown): string | undefined =>
    (call as AssembledContext).saveTurnNote ?? (call as AssembledContext).systemPrompt ?? undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    inspect.mockResolvedValueOnce({ signal: 'judge', query: 'latest figures 2026' });
    hasResearchAccess.mockResolvedValue(true);
    enrich.mockResolvedValue({
      evidence: '<web_source n="1" url="https://example.com" trust="untrusted">42</web_source>',
      sources: [{ url: 'https://example.com', title: 't' }],
    });
  });

  it('keeps a real answer and calls nothing', async () => {
    inspect.mockReset();
    inspect.mockResolvedValue(null);
    const again = vi.fn();

    await expect(finish(again, run(), ANSWER)).resolves.toBe(ANSWER);

    expect(again).not.toHaveBeenCalled();
    expect(enrich).not.toHaveBeenCalled();
  });

  it('runs the promised search and answers again with the evidence', async () => {
    const again = vi.fn(async (_followUp: AssembledContext) => ANSWER);

    const result = await finish(again);

    expect(enrich).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'latest figures 2026',
        mode: ResearchMode.SEARCH_FETCH,
        userAuthHeader: 'Bearer token',
      }),
    );
    const followUp = again.mock.calls[0]?.[0] as unknown as AssembledContext;
    expect(followUp.systemPrompt).toContain('web_source n="1"');
    expect(followUp.researchGroundingInjected).toBe(true);
    expect(JSON.stringify(followUp)).toContain(SEARCH_CONTINUATION_NOTE_FOUND.slice(0, 40));
    expect(result).toMatchObject({
      content: ANSWER.content,
      promisedSearch: { query: 'latest figures 2026', searched: true },
    });
  });

  it.each([
    ['the run was sent without research', run({ researchMode: ResearchMode.NONE }), true],
    ['the run named no research mode', run({ researchMode: undefined }), true],
    ['the plan has no research', run(), false],
    ['no bearer token', run({ userToken: '' }), true],
  ])('answers again saying the web is off when %s', async (_label, settings, access) => {
    hasResearchAccess.mockResolvedValue(access);
    const again = vi.fn(async (_followUp: AssembledContext) => ANSWER);

    const result = await finish(again, settings);

    expect(enrich).not.toHaveBeenCalled();
    expect(JSON.stringify(again.mock.calls[0]?.[0])).toContain(
      SEARCH_CONTINUATION_NOTE_OFF.slice(0, 40),
    );
    expect(result.promisedSearch).toEqual({ query: 'latest figures 2026', searched: false });
    expect(noteOf(again.mock.calls[0]?.[0])).toBeDefined();
  });

  it('says nothing was found when the search is empty or fails', async () => {
    enrich.mockRejectedValue(new Error('search down'));
    const again = vi.fn(async (_followUp: AssembledContext) => ANSWER);

    await finish(again);

    expect(JSON.stringify(again.mock.calls[0]?.[0])).toContain(
      SEARCH_CONTINUATION_NOTE_EMPTY.slice(0, 40),
    );
  });

  it('searches once for lanes that promise the same query', async () => {
    inspect.mockReset();
    inspect.mockResolvedValue({ signal: 'judge', query: 'Latest Figures 2026' });
    const settings = run();

    await Promise.all([finish(async () => ANSWER, settings), finish(async () => ANSWER, settings)]);

    expect(enrich).toHaveBeenCalledTimes(1);
  });

  it('keeps a second promise as it is: one round per answer', async () => {
    const again = vi.fn(async (_followUp: AssembledContext) => PROMISE);

    const result = await finish(again);

    expect(again).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(result.content).toBe(PROMISE.content);
  });

  it('does nothing once the run was stopped', async () => {
    const again = vi.fn();

    const result = await runAsLabRun(async () => {
      bindLabRunStop(() => true);
      return finish(again);
    });

    expect(result).toBe(PROMISE);
    expect(again).not.toHaveBeenCalled();
  });
});

describe('Compare and Consensus ask a lane again after a promised search', () => {
  const run = (): SurfacePromisedSearchRun => ({
    userId: 'u1',
    threadId: 'thread-1',
    request: 'latest figures?',
    researchMode: ResearchMode.AUTO,
    userToken: 'token',
    searches: new Map(),
  });
  const promisedSearch = {
    finish: vi.fn(async (request: SurfacePromisedSearchRequest) => ({
      ...(await request.again(request.context)),
      promisedSearch: { query: 'q', searched: true },
    })),
  };

  it('Compare: the follow-up is a new paid lane call without the first hold', async () => {
    const streamModelForLane = vi.fn().mockResolvedValueOnce(PROMISE).mockResolvedValueOnce(ANSWER);
    const compare = Object.assign(Object.create(ParallelExecutionManager.prototype) as object, {
      chatExecutionManager: { streamModelForLane },
      promisedSearch,
      longIo: undefined,
    }) as unknown as { answerLane: (...args: unknown[]) => Promise<LlmResponse> };

    const result = await compare.answerLane(
      { provider: 'OPENAI', model: 'gpt-5-mini' },
      context,
      undefined,
      { threadId: 'thread-1', messageId: 'lane', laneId: 'lane', parallelGroupId: 'g' },
      { metered: true, reservationId: 'r1' },
      null,
      undefined,
      run(),
    );

    expect(result).toMatchObject({ content: ANSWER.content, promisedSearch: { searched: true } });
    expect(streamModelForLane).toHaveBeenCalledTimes(2);
    // No hold of its own: the chokepoint reserves for this new call.
    expect(streamModelForLane.mock.calls[1]?.[6]).toEqual({
      surface: PaygSurface.COMPARE,
      workflow: PAYG_WORKFLOW_COMPARE_LANE,
      threadId: 'thread-1',
    });
  });

  it('Consensus: the candidate answers again and the row records the search', async () => {
    const callProvider = vi.fn().mockResolvedValueOnce(PROMISE).mockResolvedValueOnce(ANSWER);
    const consensus = Object.assign(Object.create(ConsensusExecutionManager.prototype) as object, {
      chatExecutionManager: { callProvider },
      promisedSearch,
      longIo: undefined,
    }) as unknown as { executeSingleModel: (...args: unknown[]) => Promise<unknown> };

    const row = await consensus.executeSingleModel(
      { provider: 'OPENAI', model: 'gpt-5-mini' },
      context,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      run(),
    );

    expect(row).toMatchObject({
      status: 'completed',
      content: ANSWER.content,
      promisedSearch: { query: 'q', searched: true },
    });
    expect(callProvider).toHaveBeenCalledTimes(2);
  });
});
