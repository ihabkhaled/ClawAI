/**
 * What a video project costs the user who picked their own model as its writer, through the real execution
 * chokepoint and the real dispatch managers. Only the model, image-service and the billing account are faked.
 *
 * The rules: nothing is written on the user's model for a video they will not get, and a regenerate is its own
 * run, with its own billing ids and its own project.
 */
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { VideoGenerationManager } from '../managers/video-generation.manager';
import { VideoProjectDispatchManager } from '../managers/video-project-dispatch.manager';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import { runAsChargedTurn } from '../utilities/turn-charge.utility';
import { buildDirectorModel } from '../utilities/video-director-model.utility';
import { writeStoryboard } from '../../video-director';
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

const PROJECTS = '/internal/video-projects';
const ok = (data: unknown): unknown => ({ ok: true, status: 200, data });
const refusal = (code: string): { refusal: unknown } => ({
  refusal: { code, textKey: 'x', params: {} },
});

/**
 * image-service as a whole: what it says before writing, and what it says to the create that follows. A create
 * answers the same refusal the preflight would, which is what the real service does.
 */
const fakeNetwork = (preflight: Preflight): void => {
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

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      IMAGE_SERVICE_URL: 'http://image.test',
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
      new VideoProjectDispatchManager(planner),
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
    expect(new Set(ids).size).toBe(3);
    // auth-service refuses a longer id, and image-service a longer key.
    for (const id of [...ids, String(regenerated)]) expect(id.length).toBeLessThanOrEqual(128);
  });
});
