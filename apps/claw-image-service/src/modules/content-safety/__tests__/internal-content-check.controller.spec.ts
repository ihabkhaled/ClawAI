import 'reflect-metadata';

import { describe, expect, it, vi } from 'vitest';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { MEDIA_START_PATHS } from '../constants/content-safety.constants';
import { InternalContentCheckController } from '../controllers/internal-content-check.controller';
import { type ContentCheckDto, contentCheckSchema } from '../dto/content-check.dto';
import { ContentSafetyNoAnswerPolicy, ContentSafetySurface } from '../enums/content-safety.enums';
import { ContentSafetyService } from '../services/content-safety.service';
import type { ContentJudgeAnswer } from '../types/content-safety.types';
import { fakeJudge, NEUTRAL_ANSWER, safetySettingsStub } from './fixtures/content-safety.fixture';

const SILENT: ContentJudgeAnswer = { answered: false, reason: 'TIMEOUT' };

function setUp(answer: ContentJudgeAnswer = NEUTRAL_ANSWER) {
  const judge = fakeJudge(answer);
  const metrics = { record: vi.fn(), recordCost: vi.fn() };
  const service = new ContentSafetyService(judge, safetySettingsStub(), metrics as never);
  return { judge, service, controller: new InternalContentCheckController(service) };
}

const body = (
  surface: ContentSafetySurface,
  extra: Record<string, unknown> = {},
): ContentCheckDto =>
  new ZodValidationPipe(contentCheckSchema).transform(
    { userId: 'user-1', surface, texts: ['placeholder request A'], ...extra },
    { type: 'body' },
  ) as ContentCheckDto;

describe('POST internal/content-check', () => {
  it('is behind the service token and inside the start time budget', () => {
    expect(Reflect.getMetadata('__guards__', InternalContentCheckController)).toEqual([
      ServiceTokenGuard,
    ]);
    expect(Reflect.getMetadata('path', InternalContentCheckController)).toBe(
      'internal/content-check',
    );
    expect(MEDIA_START_PATHS).toContain('internal/content-check');
  });

  it.each([ContentSafetySurface.PICTURE, ContentSafetySurface.VIDEO_PROJECT])(
    'lets an allowed %s request through',
    async (surface) => {
      await expect(setUp().controller.check(body(surface))).resolves.toEqual({ allowed: true });
    },
  );

  it.each([ContentSafetySurface.PICTURE, ContentSafetySurface.VIDEO_PROJECT])(
    'refuses a %s request with the shared code',
    async (surface) => {
      const { controller } = setUp({ ...NEUTRAL_ANSWER, minor: 1 });

      await expect(controller.check(body(surface))).rejects.toMatchObject({
        status: 422,
        code: 'CONTENT_NOT_ALLOWED',
      });
    },
  );

  it('stops a video and lets a picture continue when the judge is silent', async () => {
    const { controller } = setUp(SILENT);

    await expect(controller.check(body(ContentSafetySurface.VIDEO_PROJECT))).rejects.toMatchObject({
      status: 503,
      code: 'CONTENT_CHECK_UNAVAILABLE',
    });
    await expect(controller.check(body(ContentSafetySurface.PICTURE))).resolves.toEqual({
      allowed: true,
    });
  });

  it('is judged once when the media route then checks the same words and picture', async () => {
    const { controller, judge, service } = setUp();
    const picture = { base64: 'aGVsbG8=', mimeType: 'image/png' };

    await controller.check(body(ContentSafetySurface.PICTURE, { pictures: [picture] }));
    await service.assertAllowed({
      surface: ContentSafetySurface.PICTURE,
      userId: 'user-1',
      texts: ['placeholder request A'],
      pictures: [picture],
      onNoAnswer: ContentSafetyNoAnswerPolicy.CONTINUE,
    });

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it.each([
    { surface: 'speech' },
    { userId: '' },
    { texts: ['a', 'b', 'c', 'd', 'e'] },
    { pictures: [{ base64: '' }] },
  ])('refuses the body %o', (bad) => {
    expect(() => body(ContentSafetySurface.PICTURE, bad)).toThrow();
  });
});
