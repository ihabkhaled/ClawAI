/**
 * What a video project costs the user who picked their own model as its writer, through the real execution
 * chokepoint and the real dispatch managers. Only the model, image-service and the billing account are faked.
 *
 * The rules: nothing is written on the user's model for a video they will not get; a story that comes to nothing
 * through our fault is given back; a regenerate and each Compare lane are their own run and project.
 */
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { VideoGenerationManager } from '../managers/video-generation.manager';
import { VideoProjectDispatchManager } from '../managers/video-project-dispatch.manager';
import { VideoStoryRefundManager } from '../managers/video-story-refund.manager';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import type { ParallelModelResponse } from '../types/parallel.types';
import { runAsChargedTurn } from '../utilities/turn-charge.utility';
import { buildDirectorModel } from '../utilities/video-director-model.utility';
import { DirectorFailure, writeStoryboard } from '../../video-director';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { VideoStoryRefundState } from '../../../generated/prisma';
import type { VideoStoryRefundRecord } from '../types/director-charges.types';
import {
  asAccessControlService,
  createFakePaygAccessControl,
} from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../video-director', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  writeStoryboard: vi.fn(),
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };

type Call = { url: string; body?: Record<string, unknown> };
type Preflight = (look: unknown) => { status: number; data: unknown };
/** What the create route answers for the nth project asked for; a network failure is a throw. */
type Create = (body: Record<string, unknown>, nth: number) => unknown;

const PROJECTS = '/internal/video-projects';
const ok = (data: unknown): unknown => ({ ok: true, status: 200, data });
const refusal = (code: string): { refusal: unknown } => ({
  refusal: { code, textKey: 'x', params: {} },
});

/**
 * image-service as a whole: what it says before writing, and what it says to the create that follows. A create
 * answers the same refusal the preflight would, which is what the real service does.
 */
const fakeNetwork = (preflight: Preflight, create?: Create): void => {
  let projects = 0;
  httpRequest.mockImplementation((request: Call) => {
    const { url, body } = request;
    if (url.includes('/director-limits')) {
      return Promise.resolve(
        ok({
          enabled: true,
          limits: { maxMaterialChars: 4_000, maxOutputTokens: 2_000, maxShots: 6 },
          defaults: { seconds: 15, maxSeconds: 60, height: 720 },
          look: { filmedEnabled: true, drawnEnabled: true },
        }),
      );
    }
    if (url.endsWith('/content-check')) return Promise.resolve(ok({ allowed: true }));
    if (url.endsWith(`${PROJECTS}/preflight`)) {
      const answer = preflight(body?.['look']);
      return Promise.resolve({ ok: answer.status === 200, ...answer });
    }
    if (url.includes('/internal/credit/job-refund')) {
      return Promise.resolve(ok({ pending: false, refundedMicroUsd: 5 }));
    }
    if (url.endsWith(PROJECTS) && create !== undefined) {
      projects += 1;
      return Promise.resolve(create(body ?? {}, projects));
    }
    if (url.endsWith(PROJECTS)) {
      const said = preflight(body?.['look']).data as { refusal?: unknown };
      return Promise.resolve(
        ok(said?.refusal === undefined ? { projectId: 'project-1' } : { refusal: said.refusal }),
      );
    }
    if (url.includes('/assistant-models/')) {
      return Promise.resolve(
        ok([{ provider: 'local-ollama', modelAlias: 'planner', maxTokens: 64, timeoutMs: 1_000 }]),
      );
    }
    if (url.includes('/ollama/generate')) {
      return Promise.resolve(ok({ response: 'a planner storyboard', done: true }));
    }
    if (url.includes('/connectors/config')) {
      return Promise.resolve(ok({ provider: 'OPENAI', apiKey: 'k', baseUrl: null }));
    }
    return Promise.resolve(
      ok({
        model: 'm',
        choices: [{ message: { content: 'a storyboard' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 900, completion_tokens: 120 },
      }),
    );
  });
};

const calls = (): Call[] => httpRequest.mock.calls.map((call) => call[0] as Call);
const creates = (): Call[] => calls().filter((call) => call.url.endsWith(PROJECTS));

const context = (): AssembledContext =>
  ({
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [
      {
        id: 'm1',
        threadId: 't1',
        role: 'USER',
        content: 'placeholder request A',
        metadata: null,
        provider: null,
        model: null,
      },
    ],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    turnIntent: { kind: 'VIDEO', source: 'MODEL', confidence: 0.9, media: { voice: true } },
  }) as unknown as AssembledContext;

describe('a video written by the user picked model: what it costs', () => {
  let account: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  let video: VideoGenerationManager;
  let records: Map<string, VideoStoryRefundRecord>;
  let stories: VideoStoryRefundManager;
  let perHour: number;
  let counterDown: boolean;
  let abandonedAfterMs: number;

  /** The real refund manager over a table kept in memory: a new one is a new process on the same table. */
  const storyRefunds = (): VideoStoryRefundManager => {
    const rows = (): VideoStoryRefundRecord[] => [...records.values()];
    const isOpen = (id: string): boolean => records.get(id)?.state === VideoStoryRefundState.OPEN;
    const repository = {
      open: (row: VideoStoryRefundRecord) => {
        if (!records.has(row.id) || isOpen(row.id)) records.set(row.id, { ...row });
        return Promise.resolve();
      },
      drop: (id: string) => {
        if (isOpen(id)) records.delete(id);
        return Promise.resolve();
      },
      listPending: () =>
        Promise.resolve(rows().filter((row) => row.state === VideoStoryRefundState.PENDING)),
      listAbandoned: (before: Date) =>
        Promise.resolve(rows().filter((row) => isOpen(row.id) && row.createdAt < before)),
      save: (id: string, state: VideoStoryRefundState, attempts: number) => {
        records.set(id, { ...(records.get(id) as VideoStoryRefundRecord), state, attempts });
        return Promise.resolve();
      },
      // One step, as the real repository's per-user lock makes it.
      claim: (row: VideoStoryRefundRecord, _since: Date, limit: number) => {
        if (counterDown) return Promise.reject(new Error('database is down'));
        if (records.has(row.id) && !isOpen(row.id)) return Promise.resolve('known');
        const had = rows().filter((other) => other.userId === row.userId && !isOpen(other.id));
        if (had.length >= limit) {
          records.delete(row.id);
          return Promise.resolve('over');
        }
        records.set(row.id, { ...row, state: VideoStoryRefundState.PENDING });
        return Promise.resolve('claimed');
      },
    };
    const {
      videoStoryRefundsPerHour,
      videoStoryRefundMaxAttempts,
      videoStoryRefundAbandonedAfterMs,
    } = chatSettingsRegistry.settings;
    const settings = {
      get: (definition: { key: string; default: number }) => {
        if (definition.key === videoStoryRefundsPerHour.key) return perHour;
        if (definition.key === videoStoryRefundAbandonedAfterMs.key) return abandonedAfterMs;
        return definition.key === videoStoryRefundMaxAttempts.key ? 3 : definition.default;
      },
    };
    return new VideoStoryRefundManager(repository as never, settings as never);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    perHour = 10;
    counterDown = false;
    abandonedAfterMs = 900_000;
    records = new Map();
    appConfigGet.mockReturnValue({
      IMAGE_SERVICE_URL: 'http://image.test',
      AUTH_SERVICE_URL: 'http://auth.test',
      OLLAMA_SERVICE_URL: 'http://ollama.test',
      ROUTING_SERVICE_URL: 'http://routing.test',
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      OLLAMA_TOOL_LOOP_MAX_ITERATIONS: 5,
      OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS: 60_000,
    });
    vi.mocked(writeStoryboard).mockImplementation(async (_request, _limits, complete) => {
      await complete({ system: 'placeholder', user: 'placeholder', maxOutputTokens: 100 });
      return { ok: true, storyboard: { kind: 'filmed', shots: [] } as never, repaired: false };
    });
    account = createFakePaygAccessControl();
    const accessControl = asAccessControlService(account);
    const planner = new ResearchGateService();
    video = new VideoGenerationManager(
      accessControl,
      planner,
      new VideoProjectDispatchManager(planner, (stories = storyRefunds())),
    );
    const optional = Array.from({ length: 8 }, () => undefined);
    manager = new ChatExecutionManager(
      {
        buildPromptString: vi.fn().mockReturnValue('placeholder'),
        buildChatMessages: vi.fn().mockReturnValue([{ role: 'user', content: 'placeholder' }]),
      } as never,
      { checkResponseQuality: vi.fn(), shouldReRoute: vi.fn() } as never,
      { setExecutionManager: vi.fn(), shouldActivate: vi.fn().mockReturnValue(false) } as never,
      {} as never,
      { run: vi.fn() } as never,
      accessControl,
      {} as never,
      ...(optional as []),
      video as never,
    );
  });

  const ask = () => {
    const turn = context();
    return video.generate({
      provider: 'VIDEO_GEMINI',
      model: 'veo-3.1-fast-generate-preview',
      context: turn,
      startTime: Date.now(),
      usedFallback: false,
      userId: 'user-1',
      isAutoMode: false,
      directorModel: buildDirectorModel({
        context: turn,
        routingMode: 'MANUAL_MODEL' as never,
        pickedModel: { provider: 'OPENAI', model: 'gpt-4o-mini' },
        callProvider: (...args) => manager.callProvider(...args),
      }),
    });
  };

  const covered: Preflight = () => ({ status: 200, data: { ownWriter: true } });

  it('writes on the picked model when image-service says the account covers the video', async () => {
    fakeNetwork(covered);

    await ask();

    expect(account.reserveCredit).toHaveBeenCalledTimes(1);
    expect(creates()).toHaveLength(1);
  });

  it.each(['NO_CREDIT', 'FREE_USED', 'PLATFORM_CAP'])(
    'writes nothing and charges nothing when the answer is %s',
    async (code) => {
      fakeNetwork(() => ({ status: 200, data: refusal(code) }));

      const answer = await ask();

      expect(account.reserveCredit).not.toHaveBeenCalled();
      expect(writeStoryboard).not.toHaveBeenCalled();
      expect(creates()).toHaveLength(0);
      expect(answer.content.length).toBeGreaterThan(0);
    },
  );

  it('pays for one drawn plan only when the plan may not film', async () => {
    fakeNetwork((look) => ({
      status: 200,
      data: look === 'FILMED' ? refusal('FREE_NOT_ALLOWED') : { ownWriter: true },
    }));

    await ask();

    expect(account.reserveCredit).toHaveBeenCalledTimes(1);
    expect(creates().map((call) => call.body?.['look'])).toEqual(['DRAWN']);
  });

  it.each([
    ['the balance may not cover the finished video', 200, { ownWriter: false }],
    ['image-service cannot say yet', 404, {}],
  ])('lets the planner write when %s', async (_name, status, data) => {
    fakeNetwork(() => ({ status, data }));

    await ask();

    expect(account.reserveCredit).not.toHaveBeenCalled();
    expect(calls().filter((call) => call.url.includes('/ollama/generate'))).toHaveLength(1);
    expect(creates()).toHaveLength(1);
  });

  it('gives a regenerate its own billing ids and project, a redelivery the same project', async () => {
    fakeNetwork(covered);
    const claims = { claim: vi.fn().mockResolvedValue(true) };

    await runAsChargedTurn(claims, 'm1:2026-12-25T10:00:00.000Z', ask);
    await runAsChargedTurn(claims, 'm1:2026-12-25T10:00:00.000Z', ask);
    await runAsChargedTurn(claims, 'm1:2026-12-25T10:05:00.000Z', ask);

    const [first, redelivered, regenerated] = creates().map(
      (call) => call.body?.['idempotencyKey'],
    );
    expect(redelivered).toBe(first);
    expect(regenerated).not.toBe(first);
    const ids = account.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    // A redelivery names the same hold (the turn's charge claim keeps it from being billed again).
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
    // auth-service refuses a longer id, and image-service a longer key.
    for (const id of [...ids, String(regenerated)]) expect(id.length).toBeLessThanOrEqual(128);
  });

  const refunds = (): Call[] =>
    calls().filter((call) => call.url.includes('/internal/credit/job-refund'));
  const created = (): unknown => ok({ projectId: 'project-1' });
  const notWritten = (reason: DirectorFailure): void => {
    vi.mocked(writeStoryboard).mockImplementation(async (_request, _limits, complete) => {
      await complete({ system: 'placeholder', user: 'placeholder', maxOutputTokens: 100 });
      return { ok: false, reason, issues: [] };
    });
  };
  const expectGivenBack = (): void => {
    const [hold] = account.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0]?.body).toMatchObject({
      userId: 'user-1',
      requestIds: [hold],
      reason: 'NO_FILE',
    });
    // Plan tokens of a story that came to nothing are not counted either.
    expect(account.recordUsage).not.toHaveBeenCalled();
  };
  const expectCharged = (): void => {
    expect(refunds()).toHaveLength(0);
    expect(account.recordUsage).toHaveBeenCalledTimes(1);
  };

  it('keeps the charge of a story that became a project', async () => {
    fakeNetwork(covered, created);

    await ask();

    expectCharged();
  });

  it.each([DirectorFailure.INVALID, DirectorFailure.UNAVAILABLE])(
    'gives the story back when it could not be read (%s)',
    async (reason) => {
      notWritten(reason);
      fakeNetwork(covered, created);

      await ask();

      expectGivenBack();
    },
  );

  it.each([
    ['its schema is refused', ok(refusal('INVALID_STORYBOARD'))],
    ['it is over our length limit', ok(refusal('TOO_LONG'))],
    ['the wallet moved since the price was asked', ok(refusal('NO_CREDIT'))],
    ['image-service fails', { ok: false, status: 500, data: {} }],
    [
      'the content check cannot answer',
      { ok: false, status: 503, data: { code: 'CONTENT_CHECK_UNAVAILABLE' } },
    ],
  ])('gives the story back when %s', async (_name, answer) => {
    fakeNetwork(covered, () => answer);

    await ask();

    expectGivenBack();
  });

  it('keeps the charge when the writer itself declines the request, as a chat refusal is', async () => {
    notWritten(DirectorFailure.REFUSED);
    fakeNetwork(covered, created);

    await ask();

    expectCharged();
  });

  it('keeps the charge when the content check refuses the story', async () => {
    fakeNetwork(covered, () => ({ ok: false, status: 422, data: { code: 'CONTENT_NOT_ALLOWED' } }));

    await ask();

    expectCharged();
  });

  it('gives back the first delivery too when a restarted turn ends in our fault', async () => {
    const claims = { claim: vi.fn().mockResolvedValue(true) };
    const turn = 'm1:2026-12-25T10:00:00.000Z';
    fakeNetwork(covered, (_body, nth) =>
      nth === 1 ? created() : { ok: false, status: 500, data: {} },
    );

    await runAsChargedTurn(claims, turn, ask);
    await runAsChargedTurn(claims, turn, ask);

    const [first] = account.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    expect(refunds()[0]?.body?.['requestIds']).toEqual([first]);
  });

  /** image-service as above, with auth-service's refund route answering as `refunded` says. */
  const refundAnswers = (refunded: () => Promise<unknown>): void => {
    fakeNetwork(covered, () => ({ ok: false, status: 500, data: {} }));
    const network = httpRequest.getMockImplementation() as (request: Call) => Promise<unknown>;
    httpRequest.mockImplementation((request: Call) =>
      request.url.includes('/job-refund') ? refunded() : network(request),
    );
  };
  const away = (): Promise<unknown> => Promise.reject(new Error('timeout'));
  const booked = (): Promise<unknown> => Promise.resolve(ok({ pending: false }));
  const onlyRecord = (): VideoStoryRefundRecord | undefined => [...records.values()][0];

  it.each([
    ['auth-service does not answer', away],
    ['the hold is still open', () => Promise.resolve(ok({ pending: true }))],
  ])('keeps the refund and sends the same ids again when %s', async (_name, first) => {
    refundAnswers(vi.fn().mockImplementationOnce(first).mockImplementation(booked));

    await ask();
    expect(onlyRecord()?.state).toBe(VideoStoryRefundState.PENDING);
    await stories.sweep();
    await stories.sweep();

    const sent = refunds().map((call) => call.body?.['requestIds']);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(onlyRecord()).toMatchObject({ state: VideoStoryRefundState.DONE, attempts: 2 });
  });

  it('gives up after the set number of tries and leaves the record to be found', async () => {
    refundAnswers(away);

    await ask();
    for (let sweep = 0; sweep < 5; sweep += 1) await stories.sweep();

    expect(refunds()).toHaveLength(3);
    expect(onlyRecord()).toMatchObject({
      state: VideoStoryRefundState.FAILED,
      attempts: 3,
      userId: 'user-1',
    });
  });

  it('asks once for a turn answered again after a restart', async () => {
    const claims = { claim: vi.fn().mockResolvedValue(true) };
    refundAnswers(booked);

    await runAsChargedTurn(claims, 'm1:2026-12-25T10:00:00.000Z', ask);
    await runAsChargedTurn(claims, 'm1:2026-12-25T10:00:00.000Z', ask);

    expect(refunds()).toHaveLength(1);
    expect(records.size).toBe(1);
  });

  it('charges a story over the hourly limit and says so', async () => {
    perHour = 1;
    notWritten(DirectorFailure.INVALID);
    fakeNetwork(covered, created);

    const first = await ask();
    account.recordUsage.mockClear();
    const second = await ask();

    expect(refunds()).toHaveLength(1);
    expect(account.recordUsage).toHaveBeenCalledTimes(1);
    expect(second.content).toContain('charged');
    expect(first.content).not.toContain('charged.');
  });

  it.each([
    [
      'the content check cannot answer',
      { ok: false, status: 503, data: { code: 'CONTENT_CHECK_UNAVAILABLE' } },
    ],
    ['image-service fails', { ok: false, status: 500, data: {} }],
  ])('counts every lost story against the limit, also when %s', async (_name, answer) => {
    perHour = 0;
    fakeNetwork(covered, () => answer);

    const reply = await ask();

    expectCharged();
    expect(reply.content).toContain('charged');
    // No single clip on top of a story that was charged this way.
    expect(calls().filter((call) => call.url.includes('veo'))).toHaveLength(0);
    expect(reply.mediaGenerations).toBeUndefined();
  });

  it('gives no more back than the limit to chats that fail at the same moment', async () => {
    perHour = 3;
    notWritten(DirectorFailure.INVALID);
    fakeNetwork(covered, created);
    const claims = { claim: vi.fn().mockResolvedValue(true) };

    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        runAsChargedTurn(claims, `m1:2026-12-25T10:00:0${String(i)}.000Z`, ask),
      ),
    );

    expect(refunds()).toHaveLength(3);
    expect(account.recordUsage).toHaveBeenCalledTimes(7);
  });

  it('refunds nothing when the counter cannot be read', async () => {
    counterDown = true;
    stories = storyRefunds();
    video = new VideoGenerationManager(
      asAccessControlService(account),
      new ResearchGateService(),
      new VideoProjectDispatchManager(new ResearchGateService(), stories),
    );
    notWritten(DirectorFailure.INVALID);
    fakeNetwork(covered, created);

    await ask();

    expectCharged();
  });

  /** The create gets no answer; the lookup by key says what `found` says. */
  const createTimesOut = (found: Record<string, string>): void => {
    fakeNetwork(covered, () => {
      throw new Error('timeout');
    });
    const network = httpRequest.getMockImplementation() as (request: Call) => unknown;
    httpRequest.mockImplementation((request: Call) =>
      request.url.includes('/by-key?') ? Promise.resolve(ok(found)) : network(request),
    );
  };

  it('shows the project a timed out create did make, and makes no clip', async () => {
    createTimesOut({ projectId: 'project-7' });

    const reply = await ask();

    expect(reply.mediaGenerations?.map((ref) => ref.id)).toEqual(['project-7']);
    const lookup = calls().find((call) => call.url.includes('/by-key?'));
    const key = String(creates()[0]?.body?.['idempotencyKey']);
    expect(new URL(lookup?.url ?? '').searchParams.get('idempotencyKey')).toBe(key);
    expectCharged();
  });

  it('makes no clip when a timed out create cannot be confirmed', async () => {
    createTimesOut({});

    const reply = await ask();

    expect(reply.content).toContain('could not confirm');
    expect(reply.mediaGenerations).toBeUndefined();
    expectGivenBack();
  });

  it('says that the writing is charged on top of the price, only when the user model wrote', async () => {
    fakeNetwork(covered, created);
    const own = await ask();
    fakeNetwork(() => ({ status: 200, data: { ownWriter: false } }), created);
    const planner = await ask();

    expect(own.content).toContain('on top of the video price');
    expect(planner.content).not.toContain('on top of the video price');
  });

  it('leaves nothing on record for a story that is kept', async () => {
    fakeNetwork(covered, created);

    await ask();

    expect(records.size).toBe(0);
  });

  it('gives a story back exactly once after the process died while writing it', async () => {
    perHour = 3;
    // The paid call is made and the process stops: nothing after it ever runs.
    let paid = false;
    vi.mocked(writeStoryboard).mockImplementationOnce(async (_request, _limits, complete) => {
      await complete({ system: 'placeholder', user: 'placeholder', maxOutputTokens: 100 });
      paid = true;
      return new Promise<never>(() => undefined);
    });
    fakeNetwork(covered, created);
    void ask();
    await vi.waitFor(() => {
      expect(paid).toBe(true);
    });
    const [hold] = account.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    const restarted = storyRefunds();

    await restarted.sweep();
    expect(refunds()).toHaveLength(0); // still young enough to be running
    abandonedAfterMs = -1;
    await restarted.sweep();
    await restarted.sweep();

    expect(refunds().map((call) => call.body?.['requestIds'])).toEqual([[hold]]);
    // It takes one of the hour's three places: of three more lost stories only two come back.
    notWritten(DirectorFailure.INVALID);
    const claims = { claim: vi.fn().mockResolvedValue(true) };
    for (const minute of ['1', '2', '3']) {
      await runAsChargedTurn(claims, `m1:2026-12-25T10:0${minute}:00.000Z`, ask);
    }
    expect(refunds()).toHaveLength(3);
  });

  /** Two video lanes of one send through the real Compare manager. */
  const compare = async () => {
    const lanes = new ParallelExecutionManager(
      manager,
      {} as never,
      {} as never,
      {} as never,
      { emitProgressStage: vi.fn(), emitError: vi.fn() } as never,
      {} as never,
      {} as never,
    );
    const run = Reflect.get(lanes, 'executeAllModels') as (
      ...args: unknown[]
    ) => Promise<ParallelModelResponse[]>;
    const target = { provider: 'VIDEO_GEMINI', model: 'veo-3.1-fast-generate-preview' };
    return run.call(
      lanes,
      'user-1',
      [target, target],
      context(),
      undefined,
      { enabled: false, model: null },
      { enabled: false, model: null },
      'group-1',
      't1',
      [undefined, undefined],
    );
  };

  it('gives each Compare lane of one send its own project that waits for Start', async () => {
    fakeNetwork(covered, (_body, nth) => ok({ projectId: `project-${String(nth)}` }));

    const answers = await compare();

    const keys = creates().map((call) => call.body?.['idempotencyKey']);
    expect(new Set(keys).size).toBe(2);
    expect(creates().map((call) => call.body?.['confirmFirst'])).toEqual([true, true]);
    expect(answers.map((answer) => answer.mediaGenerations?.[0]?.id).sort()).toEqual([
      'project-1',
      'project-2',
    ]);
  });

  it('lets the other Compare lane finish when one is refused', async () => {
    fakeNetwork(covered, (_body, nth) =>
      nth === 1 ? ok(refusal('INVALID_STORYBOARD')) : ok({ projectId: 'project-2' }),
    );

    const answers = await compare();

    expect(answers.map((answer) => answer.status)).toEqual(['completed', 'completed']);
    expect(answers.flatMap((answer) => answer.mediaGenerations ?? [])).toHaveLength(1);
  });

  it('starts a video of a single chat answer as before', async () => {
    fakeNetwork(covered, created);

    await ask();

    expect(creates()[0]?.body).not.toHaveProperty('confirmFirst');
  });
});
