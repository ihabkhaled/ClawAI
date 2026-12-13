import { type Mock, vi } from 'vitest';
import { PaygSurface, TokenUsageSource } from '@claw/shared-types';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import {
  INTERNAL_GENERATE_MAX_IMAGES,
  INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES,
} from '../constants/internal-generate.constants';
import { internalGenerateSchema } from '../dto/internal-generate.dto';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import type { LlmResponse } from '../types/execution.types';
import {
  internalGenerateImagesViolation,
  withEstimatedImageTokens,
} from '../utilities/internal-generate-images.utility';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../../../common/utilities', () => ({
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
  recordGet: <T>(record: Record<string, T> | undefined | null, key: string): T | undefined =>
    !record ? undefined : Object.entries(record).find(([k]) => k === key)?.[1],
  buildFileDeliveryEntries: vi.fn().mockReturnValue([]),
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      AUTH_SERVICE_URL: 'http://auth:4001',
    }),
  },
}));

const JPEG = '/9j/4AAQSkZJRg==';

const BODY = {
  userId: 'user-1',
  requestId: 'hlm:job1:model:0:batch:0:0',
  surface: PaygSurface.HIGHLIGHT_MODELS,
  provider: 'OPENAI',
  model: 'gpt-5',
  systemPrompt: 'judge',
  userPrompt: 'candidates',
  maxTokens: 500,
  images: [{ base64: JPEG }, { base64: JPEG }],
};

/** A JPEG of exactly `bytes` decoded bytes. */
function jpegOf(bytes: number): string {
  const data = Buffer.alloc(bytes);
  data.set([0xff, 0xd8, 0xff]);
  return data.toString('base64');
}

describe('internalGenerateSchema for Highlight Studio picks', () => {
  const accepts = (body: unknown): boolean => internalGenerateSchema.safeParse(body).success;

  it('takes the body live-service sends, with and without images', () => {
    expect(accepts(BODY)).toBe(true);
    expect(accepts({ ...BODY, images: undefined })).toBe(true);
  });

  it('requires a requestId', () => {
    expect(accepts({ ...BODY, requestId: undefined })).toBe(false);
    expect(accepts({ ...BODY, surface: PaygSurface.LIVE_ENHANCE, images: undefined })).toBe(true);
  });

  it.each([
    PaygSurface.CHAT,
    PaygSurface.LIVE_ENHANCE,
    PaygSurface.WORKSPACE_ACTION,
    PaygSurface.HIGHLIGHT_STUDIO,
  ])('refuses images on %s', (surface) => {
    expect(accepts({ ...BODY, surface })).toBe(false);
  });

  it('takes 16 images and 300 KB each, and refuses one more of either', () => {
    expect(INTERNAL_GENERATE_MAX_IMAGES).toBe(16);
    expect(accepts({ ...BODY, images: Array(16).fill({ base64: JPEG }) })).toBe(true);
    expect(accepts({ ...BODY, images: Array(17).fill({ base64: JPEG }) })).toBe(false);
    expect(accepts({ ...BODY, images: [{ base64: jpegOf(307_200) }] })).toBe(true);
    expect(accepts({ ...BODY, images: [{ base64: jpegOf(307_201) }] })).toBe(false);
  });

  it('refuses more than 4 MiB together', () => {
    expect(INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES).toBe(4 * 1024 * 1024);
    // 13 x 300,000 = 3.9 MB is inside 4,194,304 bytes; the 14th passes it.
    const images = (count: number) => Array(count).fill({ base64: jpegOf(300_000) });
    expect(accepts({ ...BODY, images: images(13) })).toBe(true);
    expect(accepts({ ...BODY, images: images(14) })).toBe(false);
    expect(internalGenerateImagesViolation(images(14))).toBe(
      'The images are larger than 4 MB together',
    );
  });

  it('holds the live-service figures: a judge call of 8 sweep sheets and 8 close looks fits', () => {
    // 8 x 300 KB sweep sheets and 8 x 200 KB close looks, the largest a seeing judge call sends.
    const sweep = Array(8).fill({ base64: jpegOf(300 * 1024) });
    const close = Array(8).fill({ base64: jpegOf(200 * 1024) });
    expect(accepts({ ...BODY, images: [...sweep, ...close] })).toBe(true);
  });

  it.each([
    ['an empty list', []],
    ['a PNG', [{ base64: 'iVBORw0KGgo=' }]],
    ['a data URL', [{ base64: `data:image/jpeg;base64,${JPEG}` }]],
    ['a URL', [{ base64: 'https://example.com/a.jpg' }]],
    ['broken base64', [{ base64: '/9j/AB=CD===' }]],
    ['an extra field', [{ base64: JPEG, url: 'x' }]],
  ])('refuses %s', (_label, images) => {
    expect(accepts({ ...BODY, images })).toBe(false);
  });

  it.each([
    ['one huge invalid string', `/9j/${'A'.repeat(5_000_000)}!`],
    ['a run of padding', `/9j/${'='.repeat(5_000_000)}`],
    ['a long string inside the cap that fails last', `/9j/${'A'.repeat(409_592)}==!A`],
  ])('checks %s within the time budget', (_label, base64) => {
    const started = performance.now();
    expect(accepts({ ...BODY, images: Array(16).fill({ base64 }) })).toBe(false);
    expect(internalGenerateImagesViolation([{ base64 }])).not.toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('generateOnce for a Highlight Studio pick', () => {
  let access: ReturnType<typeof createFakePaygAccessControl> & { assertCanUseHighlightPick: Mock };
  let manager: ChatExecutionManager;
  let sent: Array<{ url: string; body: Record<string, unknown> }>;

  const args = (overrides: Partial<InternalGenerateArgs> = {}): InternalGenerateArgs => ({
    ...BODY,
    ...overrides,
  });

  const provider = (reply: unknown, baseUrl = 'https://api.openai.com/v1'): void => {
    httpRequest.mockImplementation(
      async (options: { url: string; body?: Record<string, unknown> }) => {
        if (options.url.startsWith('http://connector')) {
          return { ok: true, status: 200, data: { baseUrl, apiKey: 'key' } };
        }
        sent.push({ url: options.url, body: options.body ?? {} });
        return { ok: true, status: 200, data: reply };
      },
    );
  };

  const OPENAI_REPLY = {
    choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 3000, completion_tokens: 20 },
  };

  beforeEach(() => {
    sent = [];
    httpRequest.mockReset();
    access = {
      ...createFakePaygAccessControl(),
      assertCanUseHighlightPick: vi.fn().mockResolvedValue(undefined),
    };
    manager = new ChatExecutionManager(
      {} as unknown as ContextAssemblyManager,
      {} as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      { emitProgressStage: vi.fn(), emitError: vi.fn() } as unknown as ChatStreamService,
      {} as unknown as SearchFirstManager,
      access as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      {} as unknown as LocalModelSelectionService,
    );
  });

  it('gates the pick, holds the images as prompt tokens and sends them as data parts', async () => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args());

    const textTokens = Math.ceil('judge\ncandidates'.length / 4);
    expect(access.assertCanUseHighlightPick).toHaveBeenCalledWith('user-1', {
      provider: 'OPENAI',
      model: 'gpt-5',
      promptTokens: textTokens + 4000,
      hasImages: true,
    });
    expect(access.reserveCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        surface: PaygSurface.HIGHLIGHT_MODELS,
        requestId: BODY.requestId,
        promptTokens: textTokens + 4000,
      }),
    );
    expect(sent[0]?.body['messages']).toEqual([
      { role: 'system', content: 'judge' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'candidates' },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${JPEG}` } },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${JPEG}` } },
        ],
      },
    ]);
    expect(access.finalizeCredit.mock.calls[0]?.[1]).toMatchObject({ promptTokens: 3000 });
  });

  it('uses the native images field for an Ollama connector', async () => {
    provider(
      {
        message: { role: 'assistant', content: 'ok' },
        done: true,
        prompt_eval_count: 5,
        eval_count: 1,
      },
      'https://ollama.com/api',
    );

    await manager.generateOnce(args({ provider: 'OLLAMA', model: 'kimi' }));

    expect(sent[0]?.body['messages']).toEqual([
      { role: 'system', content: 'judge' },
      { role: 'user', content: 'candidates', images: [JPEG, JPEG] },
    ]);
  });

  it('keeps a text call byte-for-byte as before', async () => {
    provider(OPENAI_REPLY);

    await manager.generateOnce(args({ images: undefined }));

    expect(sent[0]?.body['messages']).toEqual([
      { role: 'system', content: 'judge' },
      { role: 'user', content: 'candidates' },
    ]);
    expect(access.assertCanUseHighlightPick.mock.calls[0]?.[1]).toMatchObject({ hasImages: false });
  });

  it('takes no hold and calls no provider when the gate refuses the pick', async () => {
    provider(OPENAI_REPLY);
    access.assertCanUseHighlightPick.mockRejectedValue(new Error('refused'));

    await expect(manager.generateOnce(args())).rejects.toThrow('refused');

    expect(access.reserveCredit).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('adds the image tokens to usage the provider did not report, and only then', () => {
    const response = (tokenSource: TokenUsageSource): LlmResponse =>
      ({ inputTokens: 10, tokenSource }) as LlmResponse;

    expect(withEstimatedImageTokens(response(TokenUsageSource.ESTIMATED), 4000).inputTokens).toBe(
      4010,
    );
    expect(withEstimatedImageTokens(response(TokenUsageSource.NATIVE), 4000).inputTokens).toBe(10);
    expect(withEstimatedImageTokens(response(TokenUsageSource.ESTIMATED), 0).inputTokens).toBe(10);
  });
});
