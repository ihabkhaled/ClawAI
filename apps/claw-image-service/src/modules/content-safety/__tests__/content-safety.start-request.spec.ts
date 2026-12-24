import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Body, Controller, Global, type INestApplication, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { vi } from 'vitest';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import { GeminiContentJudgeAdapter } from '../adapters/gemini-content-judge.adapter';
import {
  MEDIA_CALLER_TIMEOUT_MS,
  MEDIA_START_CHECK_MAX_SECONDS,
  MEDIA_START_DEADLINE_MAX_SECONDS,
} from '../constants/content-safety.constants';
import { ContentSafetyModule } from '../content-safety.module';
import { ContentSafetyNoAnswerPolicy, ContentSafetySurface } from '../enums/content-safety.enums';
import { ContentSafetyService } from '../services/content-safety.service';
import type { ContentJudgeAnswer } from '../types/content-safety.types';
import { fakeJudge, NEUTRAL_ANSWER, safetySettingsStub } from './fixtures/content-safety.fixture';

const made = vi.fn();
/** Time the start spends before the content check (plan lookup, start picture). */
let spentBeforeCheckMs = 0;

const startController = (path: string, policy: ContentSafetyNoAnswerPolicy): unknown => {
  @Controller(path)
  class StartController {
    constructor(private readonly safety: ContentSafetyService) {}

    @Post(path === 'internal/video-projects' ? '' : 'generate')
    async generate(@Body() body: { prompt: string }): Promise<{ ok: boolean }> {
      if (spentBeforeCheckMs > 0) {
        const later = Date.now() + spentBeforeCheckMs;
        vi.spyOn(Date, 'now').mockReturnValue(later);
      }
      await this.safety.assertAllowed({
        surface: ContentSafetySurface.VIDEO_CLIP,
        userId: 'user-1',
        texts: [body.prompt],
        onNoAnswer: policy,
      });
      made(path);
      return { ok: true };
    }
  }
  return StartController;
};

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: {} },
    { provide: RedisService, useValue: {} },
    { provide: RabbitMQService, useValue: {} },
    { provide: ENTITLEMENTS_ADAPTER, useValue: {} },
  ],
  exports: [PrismaService, RedisService, RabbitMQService, ENTITLEMENTS_ADAPTER],
})
class AppGlobalsModule {}

const DOORS: ReadonlyArray<[string, string, ContentSafetyNoAnswerPolicy]> = [
  ['picture', 'internal/images', ContentSafetyNoAnswerPolicy.CONTINUE],
  ['video', 'internal/videos', ContentSafetyNoAnswerPolicy.REFUSE],
  ['voice and music', 'internal/audio', ContentSafetyNoAnswerPolicy.REFUSE],
];

describe('a media start whose caller is waiting', () => {
  let app: INestApplication;
  let url: string;
  let answerAfterMs = 0;
  let count = 0;

  const slowJudge = fakeJudge();
  const start = (path: string, signal?: AbortSignal): Promise<Response> =>
    fetch(`${url}/api/v1/${path}${path === 'internal/video-projects' ? '' : '/generate'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: `a lighthouse ${String((count += 1))}` }),
      ...(signal === undefined ? {} : { signal }),
    });
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    slowJudge.judge.mockImplementation(
      () =>
        new Promise<ContentJudgeAnswer>((resolve) => {
          setTimeout(() => resolve(NEUTRAL_ANSWER), answerAfterMs);
        }),
    );
    const module = await Test.createTestingModule({
      imports: [AppGlobalsModule, ContentSafetyModule],
      controllers: [...DOORS.map(([, path, policy]) => startController(path, policy) as never)],
    })
      .overrideProvider(GeminiContentJudgeAdapter)
      .useValue(slowJudge)
      .overrideProvider(MediaSettingsService)
      .useValue(safetySettingsStub({ [MEDIA_SETTING_KEYS.safetyStartCheckSeconds]: 0.2 }))
      .compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    url = `http://127.0.0.1:${String(app.getHttpServer().address().port)}`;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    made.mockClear();
    answerAfterMs = 0;
    spentBeforeCheckMs = 0;
  });

  it.each(DOORS)('%s: the check ends inside its own time', async (_name, path, policy) => {
    answerAfterMs = 1_500;
    const asked = Date.now();

    const response = await start(path);

    expect(Date.now() - asked).toBeLessThan(1_200);
    const refuses = policy === ContentSafetyNoAnswerPolicy.REFUSE;
    expect(response.status).toBe(refuses ? 503 : 201);
    expect(made).toHaveBeenCalledTimes(refuses ? 0 : 1);
  });

  it.each(DOORS)('%s: nothing is made for a caller that has gone away', async (_name, path) => {
    answerAfterMs = 100;
    const leaving = new AbortController();
    const request = start(path, leaving.signal).catch(() => undefined);
    await sleep(40);
    leaving.abort();
    await request;
    await sleep(150);

    expect(made).not.toHaveBeenCalled();
  });

  it.each(DOORS)('%s: nothing is made once the start time is over', async (_name, path) => {
    spentBeforeCheckMs = 27_000;

    const response = await start(path);

    expect(response.status).toBe(503);
    expect(made).not.toHaveBeenCalled();
  });

  it('leaves a quick start as it was', async () => {
    expect((await start('internal/videos')).status).toBe(201);
    expect(made).toHaveBeenCalledTimes(1);
  });

  it('gives up before chat-service does, whatever an admin picks', () => {
    const chat = join(__dirname, '../../../../../claw-chat-service/src/modules/chat-messages');
    const read = (file: string, name: string): number => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- two fixed source files of this repository
      const source = readFileSync(join(chat, file), 'utf8');
      return Number(source.split(`${name} = `)[1]?.split(';')[0]?.replaceAll('_', ''));
    };
    const limits = [
      read('constants/media-tools.constants.ts', 'MEDIA_START_TIMEOUT_MS'),
      read('constants/video-generation.constants.ts', 'VIDEO_SERVICE_TIMEOUT_MS'),
    ];

    expect(Math.min(...limits)).toBe(MEDIA_CALLER_TIMEOUT_MS);
    expect(MEDIA_START_DEADLINE_MAX_SECONDS * 1_000).toBeLessThan(MEDIA_CALLER_TIMEOUT_MS);
    expect(MEDIA_START_CHECK_MAX_SECONDS).toBeLessThan(MEDIA_START_DEADLINE_MAX_SECONDS);
  });
});
