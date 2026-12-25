/**
 * What a media turn refused by the content check costs, through the real execution chokepoint, the real dispatch
 * managers and the real planner service. Only the model, image-service and the billing account are faked.
 *
 * The owner's rule is "a refusal charges nothing": the user's own request is checked before the picture edit's
 * vision read and before the video project's storyboard writer, the two paid steps that come before the media.
 */
import { type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { VideoGenerationManager } from '../managers/video-generation.manager';
import { VideoProjectDispatchManager } from '../managers/video-project-dispatch.manager';
import { ResearchGateService } from '../services/research-gate.service';
import type { AssembledContext } from '../types/context.types';
import { buildGenerationMetaPart } from '../utilities/answer-outcome-metadata.utility';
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

const ok = (data: unknown): unknown => ({ ok: true, status: 200, data });
const refused = (code: string): unknown => ({
  ok: false,
  status: code === 'CONTENT_NOT_ALLOWED' ? 422 : 503,
  data: { code, message: 'refused' },
});

/** Every outbound call, answered by address. */
const fakeNetwork = (code: string): void => {
  httpRequest.mockImplementation((request: Call) => {
    const { url } = request;
    if (url.includes('/director-limits')) {
      return Promise.resolve(
        ok({
          enabled: true,
          limits: { maxMaterialChars: 4_000, maxOutputTokens: 2_000 },
          defaults: { seconds: 15, maxSeconds: 60, height: 720 },
          look: { filmedEnabled: true, drawnEnabled: true },
        }),
      );
    }
    if (url.startsWith('http://image')) return Promise.resolve(refused(code));
    if (url.includes('/assistant-models/')) {
      return Promise.resolve(
        ok([{ provider: 'local-ollama', modelAlias: 'planner', maxTokens: 64, timeoutMs: 1_000 }]),
      );
    }
    if (url.includes('/ollama/generate')) {
      return Promise.resolve(
        ok({ response: '{"prompt":"placeholder shot","scenes":"one"}', done: true }),
      );
    }
    if (url.includes('/connectors/config')) {
      return Promise.resolve(ok({ provider: 'GEMINI', apiKey: 'k', baseUrl: null }));
    }
    // Any other address is a chat or vision model.
    return Promise.resolve(
      ok({
        model: 'vision-model',
        choices: [{ message: { content: 'a placeholder description' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 900, completion_tokens: 120 },
      }),
    );
  });
};

const calls = (): Call[] => httpRequest.mock.calls.map((call) => call[0] as Call);

const context = (pictures: boolean, turnIntent?: Record<string, unknown>): AssembledContext =>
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
    fileContents: pictures
      ? [{ id: 'file-1', filename: 'a.png', mimeType: 'image/png', content: 'aGVsbG8=' }]
      : [],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 4096,
    ...(turnIntent === undefined ? {} : { turnIntent }),
  }) as unknown as AssembledContext;

describe('a media turn the content check refuses: what it costs', () => {
  let account: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  let video: VideoGenerationManager;

  /** Settlements of a real hold. The unmetered stand-in for a media provider settles nothing. */
  const settled = (): unknown[] =>
    account.finalizeCredit.mock.calls.filter((call) => (call[0] as { metered: boolean }).metered);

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
        buildGeminiChatMessages: vi
          .fn()
          .mockReturnValue([{ role: 'user', content: 'placeholder' }]),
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

  describe.each(['CONTENT_NOT_ALLOWED', 'CONTENT_CHECK_UNAVAILABLE'])('%s', (code) => {
    const metadata = { type: 'image_mask_refusal', maskRefusalCode: code };

    it('a picture from words: one call to image-service, no hold, no tokens, code stored', async () => {
      fakeNetwork(code);

      const answer = await manager.callProvider(
        'IMAGE_GEMINI',
        'gemini-nano-banana-2.1',
        context(false),
        Date.now(),
        false,
      );

      expect(buildGenerationMetaPart(answer)).toEqual(metadata);
      expect(calls().map((call) => call.url)).toEqual([
        'http://image.test/api/v1/internal/images/generate',
      ]);
      expect(account.reserveCredit).not.toHaveBeenCalled();
      for (const [usage] of account.recordUsage.mock.calls) {
        expect(usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      }
    });

    it('a video: the shot planner is asked once, with no user on it, and nothing is charged', async () => {
      fakeNetwork(code);

      const answer = await manager.callProvider(
        'VIDEO_GEMINI',
        'veo-3.1-fast-generate-preview',
        context(false),
        Date.now(),
        false,
      );

      expect(buildGenerationMetaPart(answer)).toEqual(metadata);
      const planner = calls().filter((call) => call.url.includes('/ollama/generate'));
      expect(planner).toHaveLength(1);
      expect(JSON.stringify(planner[0])).not.toContain('user-1');
      expect(calls()).toHaveLength(3); // planner list, planner, image-service: no chat model
      expect(account.reserveCredit).not.toHaveBeenCalled();
      expect(settled()).toHaveLength(0);
      for (const [usage] of account.recordUsage.mock.calls) {
        expect(usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      }
    });

    it('a picture edit: refused before the vision read, nothing held or charged', async () => {
      fakeNetwork(code);

      const answer = await manager.callProvider(
        'IMAGE_GEMINI',
        'gemini-nano-banana-2.1',
        context(true),
        Date.now(),
        false,
      );

      expect(buildGenerationMetaPart(answer)).toEqual(metadata);
      expect(calls().map((call) => call.url)).toEqual([
        'http://image.test/api/v1/internal/content-check',
      ]);
      expect(calls()[0]?.body).toMatchObject({
        userId: 'user-1',
        surface: 'picture',
        texts: ['placeholder request A'],
        pictures: [{ base64: 'aGVsbG8=', mimeType: 'image/png' }],
      });
      expect(account.reserveCredit).not.toHaveBeenCalled();
      expect(settled()).toHaveLength(0);
      for (const [usage] of account.recordUsage.mock.calls) {
        expect(usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      }
    });

    it('a video project: refused before the storyboard, nothing held or charged', async () => {
      fakeNetwork(code);
      vi.mocked(writeStoryboard).mockImplementation(async (_request, _limits, complete) => {
        await complete({ system: 'placeholder', user: 'placeholder', maxOutputTokens: 100 });
        return { ok: true, storyboard: { kind: 'filmed' } as never, repaired: false };
      });
      const projectContext = context(false, {
        kind: 'VIDEO',
        source: 'MODEL',
        confidence: 0.9,
        media: { voice: true },
      });

      const answer = await video.generate({
        provider: 'VIDEO_GEMINI',
        model: 'veo-3.1-fast-generate-preview',
        context: projectContext,
        startTime: Date.now(),
        usedFallback: false,
        userId: 'user-1',
        isAutoMode: false,
        directorModel: buildDirectorModel({
          context: projectContext,
          routingMode: 'MANUAL_MODEL' as never,
          pickedModel: { provider: 'OPENAI', model: 'gpt-4o-mini' },
          callProvider: (...args) => manager.callProvider(...args),
        }),
      });

      expect(buildGenerationMetaPart(answer)).toEqual(metadata);
      expect(writeStoryboard).not.toHaveBeenCalled();
      expect(calls().map((call) => call.url)).toEqual([
        'http://image.test/api/v1/internal/video-projects/director-limits?userId=user-1',
        'http://image.test/api/v1/internal/content-check',
      ]);
      expect(account.reserveCredit).not.toHaveBeenCalled();
      expect(settled()).toHaveLength(0);
      for (const [usage] of account.recordUsage.mock.calls) {
        expect(usage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      }
    });
  });
});
