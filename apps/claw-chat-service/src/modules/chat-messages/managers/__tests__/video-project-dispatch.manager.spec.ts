import { vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { httpRequest } from '../../../../common/utilities';
import { writeStoryboard } from '../../../video-director';
import type { AssembledContext } from '../../types/context.types';
import { VideoProjectDispatchManager } from '../video-project-dispatch.manager';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
vi.mock('../../../video-director', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeStoryboard: vi.fn(),
}));

const mockedHttp = vi.mocked(httpRequest);
const mockedWrite = vi.mocked(writeStoryboard);

const LIMITS = {
  enabled: true,
  limits: { maxMaterialChars: 4_000, maxOutputTokens: 2_000 },
  defaults: { seconds: 15, maxSeconds: 60, height: 720 },
  look: { filmedEnabled: true, drawnEnabled: true },
};

const context = (
  media: Record<string, unknown> | undefined,
  source: 'MODEL' | 'HEURISTIC' = 'MODEL',
): AssembledContext =>
  ({
    userId: 'user-1',
    threadMessages: [
      {
        role: 'USER',
        content: 'make a video about a fox in the snow',
        id: 'm1',
        threadId: 't1',
        metadata: null,
      },
    ],
    turnIntent: {
      kind: 'VIDEO',
      source,
      confidence: 0.9,
      ...(media === undefined ? {} : { media }),
    },
  }) as unknown as AssembledContext;

const input = (ctx: AssembledContext) => ({
  provider: 'VIDEO_GROK',
  model: 'm',
  context: ctx,
  startTime: Date.now(),
  usedFallback: false,
  userId: 'user-1',
});

describe('VideoProjectDispatchManager', () => {
  let manager: VideoProjectDispatchManager;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      IMAGE_SERVICE_URL: 'http://image.test',
    } as unknown as ReturnType<typeof AppConfig.get>);
    manager = new VideoProjectDispatchManager({ askPlanner: vi.fn() } as never);
    mockedWrite.mockResolvedValue({
      ok: true,
      storyboard: { kind: 'filmed' } as never,
      repaired: false,
    });
  });

  // The limits, then the content gate's yes for the user's own request, then what create answers.
  const limitsThen = (...answers: Array<{ ok: boolean; status?: number; data: unknown }>): void => {
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: LIMITS } as never);
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: { allowed: true } } as never);
    for (const answer of answers) {
      mockedHttp.mockResolvedValueOnce({ status: 200, ...answer } as never);
    }
  };

  it('does nothing for a turn that is not a model-decided VIDEO turn', async () => {
    expect(await manager.dispatch(input(context(undefined, 'HEURISTIC')))).toBeUndefined();
    expect(mockedHttp).not.toHaveBeenCalled();
  });

  it('falls back to the single clip path while projects are off or unreachable', async () => {
    mockedHttp.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { ...LIMITS, enabled: false },
    } as never);
    expect(await manager.dispatch(input(context(undefined)))).toBeUndefined();
    mockedHttp.mockRejectedValueOnce(new Error('down'));
    expect(await manager.dispatch(input(context(undefined)))).toBeUndefined();
    expect(mockedWrite).not.toHaveBeenCalled();
  });

  it('writes the story, creates the project and answers with a videoProject card', async () => {
    limitsThen({ ok: true, data: { projectId: 'proj-1', view: { status: 'awaitingStart' } } });
    const answer = await manager.dispatch(input(context({ seconds: 20 })));
    expect(answer?.mediaGenerations).toEqual([
      expect.objectContaining({ kind: 'videoProject', id: 'proj-1' }),
    ]);
    const body = mockedHttp.mock.calls[2]?.[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      userId: 'user-1',
      look: 'FILMED',
      seconds: 20,
      idempotencyKey: 'chat:m1:FILMED',
    });
  });

  it('asks the user chat model first and the planner chain only when it does not answer', async () => {
    const askPlanner = vi.fn().mockResolvedValue('{"from":"planner"}');
    manager = new VideoProjectDispatchManager({ askPlanner } as never);
    // With a director, image-service is asked first whether the user's model may write.
    limitsThen(
      { ok: true, data: { ownWriter: true } },
      { ok: true, data: { projectId: 'proj-3' } },
    );
    const directorModel = vi
      .fn()
      .mockResolvedValueOnce('{"from":"user model"}')
      .mockResolvedValueOnce(null);
    await manager.dispatch({ ...input(context({})), directorModel });
    const complete = mockedWrite.mock.calls[0]?.[2];
    const call = { system: 's', user: 'u', maxOutputTokens: 100 };
    expect(await complete?.(call)).toBe('{"from":"user model"}');
    expect(askPlanner).not.toHaveBeenCalled();
    expect(await complete?.(call)).toBe('{"from":"planner"}');
    expect(askPlanner).toHaveBeenCalledTimes(1);
  });

  it.each(['CONTENT_NOT_ALLOWED', 'CONTENT_CHECK_UNAVAILABLE'])(
    'answers a translated notice when the shared content check says %s, and shows no card',
    async (code) => {
      limitsThen({
        ok: false,
        status: code === 'CONTENT_NOT_ALLOWED' ? 422 : 503,
        data: { code },
      });
      const answer = await manager.dispatch(input(context({})));
      expect(answer?.imageMaskRefusal).toEqual({ code });
      expect(answer?.mediaGenerations).toBeUndefined();
    },
  );

  it('says in words that the video is longer than the maximum, and starts nothing', async () => {
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: LIMITS } as never);
    const answer = await manager.dispatch(input(context({ seconds: 600 })));
    expect(answer?.content).toContain('60');
    expect(answer?.mediaGenerations).toBeUndefined();
    expect(mockedWrite).not.toHaveBeenCalled();
  });

  it('retries once as a drawn video when a Free plan may not have filmed ones', async () => {
    limitsThen(
      { ok: true, data: { refusal: { code: 'FREE_NOT_ALLOWED', textKey: 'x', params: {} } } },
      { ok: true, data: { projectId: 'proj-2' } },
    );
    const answer = await manager.dispatch(input(context(undefined)));
    expect(answer?.mediaGenerations?.[0]?.id).toBe('proj-2');
    expect(mockedWrite.mock.calls.map(([request]) => request.kind)).toEqual(['FILMED', 'MOTION']);
  });

  it('asks for no spoken lines when the plan leaves the voice out, and still says one was asked', async () => {
    mockedHttp.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { ...LIMITS, voiceIncluded: false },
    } as never);
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: { allowed: true } } as never);
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: { projectId: 'p9' } } as never);

    await manager.dispatch(input(context({ voice: true, look: 'DRAWN' })));

    expect(mockedHttp.mock.calls[0]?.[0]?.url).toContain('/director-limits?userId=user-1');
    expect(mockedWrite.mock.calls[0]?.[0]).toMatchObject({ voice: false, captions: false });
    expect(mockedHttp.mock.calls[2]?.[0]?.body).toMatchObject({ voice: true });
  });

  it('turns a refusal into one sentence and never starts a project', async () => {
    limitsThen({ ok: true, data: { refusal: { code: 'NO_CREDIT', textKey: 'x', params: {} } } });
    const answer = await manager.dispatch(input(context(undefined)));
    expect(answer?.content.length).toBeGreaterThan(0);
    expect(answer?.mediaGenerations).toBeUndefined();
  });

  it('tells the price of the refused video when image-service sends it', async () => {
    limitsThen({
      ok: true,
      data: {
        refusal: { code: 'NO_CREDIT', textKey: 'x', params: { priceMicroUsd: 1_234_000 } },
      },
    });
    const answer = await manager.dispatch(input(context(undefined)));
    expect(answer?.content).toContain('$1.24');
  });

  it('says it could not plan the video when no storyboard comes back', async () => {
    limitsThen();
    mockedWrite.mockResolvedValueOnce({ ok: false, reason: 'INVALID', issues: [] } as never);
    const answer = await manager.dispatch(input(context(undefined)));
    expect(answer?.mediaGenerations).toBeUndefined();
    expect(mockedHttp).toHaveBeenCalledTimes(2);
  });

  it('asks the content gate before the storyboard, and goes on when it cannot be reached', async () => {
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: LIMITS } as never);
    mockedHttp.mockRejectedValueOnce(new Error('down'));
    mockedHttp.mockResolvedValueOnce({ ok: true, status: 200, data: { projectId: 'p4' } } as never);

    const answer = await manager.dispatch(input(context({})));

    expect(mockedHttp.mock.calls[1]?.[0]).toMatchObject({
      url: 'http://image.test/api/v1/internal/content-check',
      body: { userId: 'user-1', surface: 'video_project' },
    });
    expect(answer?.mediaGenerations?.[0]?.id).toBe('p4');
  });
});
