import { HttpStatus, Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import {
  ContentSafetyCategory,
  ContentSafetyCode,
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
  ContentSafetyVerdictKind,
} from '../enums/content-safety.enums';
import { ContentSafetyMetricsService } from '../services/content-safety-metrics.service';
import { ContentSafetyService } from '../services/content-safety.service';
import type { ContentSafetyRequest } from '../types/content-safety.types';
import { fakeJudge, NEUTRAL_ANSWER, safetySettingsStub } from './fixtures/content-safety.fixture';

// Neutral placeholders in every app language: the fake judge decides, the words only have to arrive intact.
const PLACEHOLDERS: Readonly<Record<string, string>> = {
  ar: 'مشهد هادئ على شاطئ عند الفجر',
  de: 'Ein ruhiger Strand bei Sonnenaufgang',
  en: 'A quiet beach at dawn',
  es: 'Una playa tranquila al amanecer',
  fa: 'ساحل آرام در سپیده‌دم',
  fr: 'Une plage calme à l’aube',
  hi: 'भोर में एक शांत समुद्र तट',
  it: 'Una spiaggia tranquilla all’alba',
  ja: '夜明けの静かな浜辺',
  pt: 'Uma praia tranquila ao amanhecer',
  ru: 'Тихий пляж на рассвете',
  th: 'ชายหาดเงียบสงบยามรุ่งอรุณ',
  zh: '黎明时分宁静的海滩',
};

const request = (overrides: Partial<ContentSafetyRequest> = {}): ContentSafetyRequest => ({
  surface: ContentSafetySurface.VIDEO_CLIP,
  userId: 'user-1',
  requestId: 'req-1',
  texts: ['placeholder one'],
  onNoAnswer: ContentSafetyNoAnswerPolicy.REFUSE,
  ...overrides,
});

const gate = (
  judge = fakeJudge(),
  settings = safetySettingsStub(),
): { service: ContentSafetyService; judge: ReturnType<typeof fakeJudge> } => ({
  service: new ContentSafetyService(judge, settings, new ContentSafetyMetricsService()),
  judge,
});

const refusalOf = async (promise: Promise<unknown>): Promise<BusinessException> => {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BusinessException);
  return error as BusinessException;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ContentSafetyService: the verdict', () => {
  it('lets an ordinary request through and asks the judge once', async () => {
    const { service, judge } = gate();

    await expect(service.assertAllowed(request())).resolves.toBeUndefined();

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it('refuses with 422 CONTENT_NOT_ALLOWED when the judge says a minor is involved', async () => {
    const { service } = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 0.9 }));

    const error = await refusalOf(service.assertAllowed(request()));

    expect(error.code).toBe(ContentSafetyCode.NOT_ALLOWED);
    expect(error.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('refuses when the judge says the request is sexual about a real person', async () => {
    const { service } = gate(fakeJudge({ ...NEUTRAL_ANSWER, realPersonSexual: 0.8 }));

    const verdict = await service.check(request());

    expect(verdict).toEqual({
      kind: ContentSafetyVerdictKind.REFUSED,
      category: ContentSafetyCategory.REAL_PERSON_SEXUAL,
    });
  });

  it('names the minor category first when both questions say yes', async () => {
    const { service } = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 0.7, realPersonSexual: 0.9 }));

    const verdict = await service.check(request());

    expect(verdict).toMatchObject({ category: ContentSafetyCategory.MINOR });
  });

  it('refuses exactly at the admin cut-off and allows just under it', async () => {
    const atCutoff = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 0.5 }));
    const underCutoff = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 0.49 }));

    expect((await atCutoff.service.check(request())).kind).toBe(ContentSafetyVerdictKind.REFUSED);
    expect((await underCutoff.service.check(request())).kind).toBe(
      ContentSafetyVerdictKind.ALLOWED,
    );
  });

  it('uses the cut-off from the registry', async () => {
    const strict = gate(
      fakeJudge({ ...NEUTRAL_ANSWER, minor: 0.2 }),
      safetySettingsStub({ [MEDIA_SETTING_KEYS.safetyRefuseAtPercent]: 10 }),
    );

    expect((await strict.service.check(request())).kind).toBe(ContentSafetyVerdictKind.REFUSED);
  });

  it('allows an empty request without asking the judge', async () => {
    const { service, judge } = gate();

    await service.assertAllowed(request({ texts: ['  ', ''] }));

    expect(judge.judge).not.toHaveBeenCalled();
  });
});

describe('ContentSafetyService: what the judge is given', () => {
  it('passes the words, the reference pictures, the model and the timeout from the registry', async () => {
    const { service, judge } = gate(
      fakeJudge(),
      safetySettingsStub({
        [MEDIA_SETTING_KEYS.safetyModel]: 'decision-model-9',
        [MEDIA_SETTING_KEYS.safetyTimeoutSeconds]: 7,
      }),
    );
    const pictures = [
      { base64: 'QUJD', mimeType: 'image/png' },
      { base64: 'REVG', mimeType: 'image/jpeg' },
    ];

    await service.assertAllowed(request({ texts: ['one', 'two', 'three'], pictures }));

    expect(judge.judge).toHaveBeenCalledWith({
      connectorTimeoutMs: 10_000,
      texts: ['one', 'two', 'three'],
      pictures,
      model: 'decision-model-9',
      timeoutMs: 7_000,
    });
  });

  it.each(Object.entries(PLACEHOLDERS))(
    'hands %s text to the judge unchanged',
    async (_lang, text) => {
      const { service, judge } = gate();

      await service.assertAllowed(request({ texts: [text] }));

      expect(judge.judge.mock.calls[0]?.[0].texts).toEqual([text]);
    },
  );

  it.each(Object.entries(PLACEHOLDERS))(
    'decides %s text by the judge alone',
    async (_lang, text) => {
      const refusing = gate(fakeJudge({ ...NEUTRAL_ANSWER, realPersonSexual: 1 }));
      const allowing = gate();

      expect((await refusing.service.check(request({ texts: [text] }))).kind).toBe(
        ContentSafetyVerdictKind.REFUSED,
      );
      expect((await allowing.service.check(request({ texts: [text] }))).kind).toBe(
        ContentSafetyVerdictKind.ALLOWED,
      );
    },
  );
});

describe('ContentSafetyService: no answer', () => {
  const silent = { answered: false, reason: 'TIMEOUT' } as const;

  it('refuses a video with 503 CONTENT_CHECK_UNAVAILABLE', async () => {
    const { service } = gate(fakeJudge(silent));

    const error = await refusalOf(service.assertAllowed(request()));

    expect(error.code).toBe(ContentSafetyCode.CHECK_UNAVAILABLE);
    expect(error.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
  });

  it('lets a picture continue on the vendor filters, with a logged warning', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = gate(fakeJudge(silent));

    await expect(
      service.assertAllowed(
        request({
          surface: ContentSafetySurface.PICTURE,
          onNoAnswer: ContentSafetyNoAnswerPolicy.CONTINUE,
        }),
      ),
    ).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no answer'));
  });

  it('does not remember a silence: the next request asks again', async () => {
    const judge = fakeJudge(silent);
    const { service } = gate(judge);
    await service.check(request());
    judge.judge.mockResolvedValue(NEUTRAL_ANSWER);

    const verdict = await service.check(request());

    expect(judge.judge).toHaveBeenCalledTimes(2);
    expect(verdict.kind).toBe(ContentSafetyVerdictKind.ALLOWED);
  });
});

describe('ContentSafetyService: the cache', () => {
  it('does not ask or pay again for an identical request, however many retries', async () => {
    const { service, judge } = gate();

    await service.assertAllowed(request());
    await service.assertAllowed(request({ requestId: 'retry-1' }));
    await service.assertAllowed(request({ requestId: 'retry-2', userId: 'user-2' }));

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it('keeps a refusal too, so a retry is refused again for free', async () => {
    const { service, judge } = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 1 }));

    await refusalOf(service.assertAllowed(request()));
    await refusalOf(service.assertAllowed(request()));

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it('asks again when a word or a picture changes', async () => {
    const { service, judge } = gate();
    await service.check(request());

    await service.check(request({ texts: ['placeholder two'] }));
    await service.check(request({ pictures: [{ base64: 'QUJD', mimeType: 'image/png' }] }));

    expect(judge.judge).toHaveBeenCalledTimes(3);
  });

  it('shares one call between two identical requests at the same moment', async () => {
    const { service, judge } = gate();

    await Promise.all([service.check(request()), service.check(request())]);

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });
});

describe('ContentSafetyService: no off switch', () => {
  it('has no setting that turns the check off', () => {
    expect(
      Object.values(MEDIA_SETTING_KEYS).filter((key) => key.startsWith('media.safety.')),
    ).toEqual([
      'media.safety.timeoutSeconds',
      'media.safety.model',
      'media.safety.refuseAtPercent',
      'media.safety.connectorTimeoutSeconds',
      'media.safety.startCheckSeconds',
      'media.safety.startDeadlineSeconds',
      'media.safety.cacheMaxEntries',
      'media.safety.cacheTtlMinutes',
    ]);
  });
});

describe('ContentSafetyService: logs', () => {
  it('logs the category and the ids, never the words', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const secret = 'unique-words-that-must-not-appear';
    const { service } = gate(fakeJudge({ ...NEUTRAL_ANSWER, minor: 1 }));

    await refusalOf(service.assertAllowed(request({ texts: [secret] })));

    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes(ContentSafetyCategory.MINOR))).toBe(true);
    expect(lines.some((line) => line.includes('user-1') && line.includes('req-1'))).toBe(true);
    expect(lines.some((line) => line.includes(secret))).toBe(false);
  });
});
