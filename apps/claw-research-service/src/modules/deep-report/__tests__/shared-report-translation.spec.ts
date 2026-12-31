import { type INestApplication, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule, ThrottlerStorage } from '@nestjs/throttler';
import { CachedSettingsReader } from '@claw/shared-settings';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ResearchJobStatus } from '../../../generated/prisma';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { FakeUserGuard } from '../../deep-research/__tests__/deep-share.fixture';
import { DeepShareOwnerClient } from '../../deep-research/clients/deep-share-owner.client';
import { DeepShareThrottleGuard } from '../../deep-research/guards/deep-share-throttle.guard';
import { ResearchJobShareRepository } from '../../deep-research/repositories/research-job-share.repository';
import { ResearchJobRepository } from '../../deep-research/repositories/research-job.repository';
import { hashShareToken } from '../../deep-research/utilities/deep-share.utility';
import { ClaimModelClient } from '../../validation/clients/claim-model.client';
import { SharedReportTranslationController } from '../controllers/shared-report-translation.controller';
import { ReportTranslationClaim } from '../enums/report-translation-claim.enum';
import { DeepReportRepository } from '../repositories/deep-report.repository';
import { DeepReportTranslationCache } from '../services/deep-report-translation-cache.service';
import { DeepReportTranslationService } from '../services/deep-report-translation.service';
import { SharedReportTranslationService } from '../services/shared-report-translation.service';

/**
 * A shared report translated, through a real HTTP app. The abuse cases: no sign-in, a stopped or unknown link,
 * the day's limit, and many readers asking at once (which must pay once).
 */

const SECRET = 'a'.repeat(64);
const TOKEN = 'T'.repeat(43);
const REPORT = 'Found in 2026 [1]. https://example.org/a?access_token=abc123';
const settings = new Map<string, unknown>();
const reader = {
  get: (definition: { key: string; default: unknown }) =>
    settings.has(definition.key) ? settings.get(definition.key) : definition.default,
};

let job: { userId: string; status: ResearchJobStatus; reportMarkdown: string | null };
let linkLive = true;
const rows = new Map<string, { status: string; markdown: string | null }>();
const spent: string[] = [];
const cache = new Map<string, string>();

const shares = {
  findReadable: vi.fn(async (tokenHash: string) =>
    linkLive && tokenHash === hashShareToken(TOKEN, SECRET)
      ? {
          jobId: 'job-1',
          expiresAt: null,
          job: { ...job, reportRevision: 0, reportExpiresAt: null },
        }
      : null,
  ),
};
/** The claim in one step, as the advisory lock makes it: the real one is proven on PostgreSQL. */
const reports = {
  findTranslation: vi.fn(async (_id: string, _rev: number, locale: string) => {
    return rows.get(locale) ?? null;
  }),
  claimTranslation: vi.fn(
    async (input: { locale: string; requesterId: string; perUserPerDay: number }) => {
      const kept = rows.get(input.locale);
      if (kept?.status === 'READY') {
        return { claim: ReportTranslationClaim.READY };
      }
      if (kept?.status === 'PENDING') {
        return { claim: ReportTranslationClaim.PENDING };
      }
      if (spent.filter((id) => id === input.requesterId).length >= input.perUserPerDay) {
        return { claim: ReportTranslationClaim.USER_LIMIT };
      }
      spent.push(input.requesterId);
      rows.set(input.locale, { status: 'PENDING', markdown: null });
      return {
        claim: ReportTranslationClaim.CLAIMED,
        translationId: input.locale,
        spendId: 's',
      };
    },
  ),
  stillClaimed: vi.fn(async () => true),
  finishTranslation: vi.fn(async (input: { translationId: string; markdown: string | null }) => {
    rows.set(input.translationId, {
      status: input.markdown === null ? 'FAILED' : 'READY',
      markdown: input.markdown,
    });
  }),
};
const sentPrompts: string[] = [];
const models = {
  candidate: vi.fn(async () => ({ provider: 'OPENAI', modelAlias: 'cheap' })),
  choice: vi.fn(async () => ({
    connector: 'OPENAI',
    model: 'cheap',
    style: 'openai',
    inputPerMillionMicroUsd: 100_000,
    outputPerMillionMicroUsd: 400_000,
  })),
  connection: vi.fn(async () => ({ apiKey: 'k', baseUrl: 'https://model.invalid' })),
  complete: vi.fn(async (_c: unknown, _n: unknown, prompt: { user: string }) => {
    sentPrompts.push(prompt.user);
    const part = prompt.user.split('<report_part>')[1]?.split('</report_part>')[0]?.trim() ?? '';
    return {
      content: JSON.stringify({ translation: `DE ${part}` }),
      inputTokens: 10,
      outputTokens: 10,
      sent: true,
    };
  }),
};
const redis = {
  getBounded: vi.fn(async (key: string) => cache.get(key) ?? null),
  setBounded: vi.fn(async (key: string, value: string) => {
    cache.set(key, value);
  }),
};

const owners = { isBlocked: vi.fn(async (_userId: string) => false) };
const deleteByUser = vi.fn(async () => 1);

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100_000 }])],
  controllers: [SharedReportTranslationController],
  providers: [
    SharedReportTranslationService,
    DeepReportTranslationService,
    DeepReportTranslationCache,
    DeepShareThrottleGuard,
    Reflector,
    { provide: ResearchJobShareRepository, useValue: { ...shares, deleteByUser } },
    { provide: DeepShareOwnerClient, useValue: owners },
    { provide: ResearchJobRepository, useValue: {} },
    { provide: DeepReportRepository, useValue: reports },
    { provide: ClaimModelClient, useValue: models },
    { provide: RedisService, useValue: redis },
    { provide: CachedSettingsReader, useValue: reader },
    { provide: APP_GUARD, useClass: FakeUserGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
class SharedTranslationTestModule {}

describe('translating a shared report over HTTP', () => {
  let app: INestApplication;
  let base: string;

  const call = async (
    path: string,
    body: object,
    user?: string,
  ): Promise<{ status: number; text: string; headers: Headers }> => {
    const response = await fetch(`${base}/research/deep/shared/translations${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(user === undefined ? {} : { authorization: `Bearer ${user}:USER` }),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  const ask = (user?: string, locale = 'de', token = TOKEN): ReturnType<typeof call> =>
    call('', { token, locale }, user);
  const check = (user?: string, locale = 'de'): ReturnType<typeof call> =>
    call('/status', { token: TOKEN, locale }, user);
  const ready = (): Promise<void> => vi.waitFor(() => expect(rows.get('de')?.status).toBe('READY'));

  beforeAll(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({ ENCRYPTION_KEY: SECRET } as never);
    const moduleRef = await Test.createTestingModule({
      imports: [SharedTranslationTestModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    const counts = app.get<ThrottlerStorage>(ThrottlerStorage) as unknown as Record<
      'storage' | 'hitExpirations',
      Map<string, unknown>
    >;
    counts.storage.clear();
    counts.hitExpirations?.clear();
    rows.clear();
    cache.clear();
    spent.length = 0;
    sentPrompts.length = 0;
    linkLive = true;
    job = { userId: 'owner', status: ResearchJobStatus.COMPLETED, reportMarkdown: REPORT };
    settings.clear();
    settings.set('research.deepShare.enabled', true);
    settings.set('research.deepReport.translationEnabled', true);
  });

  it("gives no translation of a suspended owner's report, even with the event lost", async () => {
    owners.isBlocked.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    await expect(ask('reader')).resolves.toMatchObject({ status: 404 });
    await expect(check('reader')).resolves.toMatchObject({ status: 404 });
    expect(deleteByUser).toHaveBeenCalledWith('owner');
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('refuses an anonymous caller on both routes, before the link or a model is looked at', async () => {
    await expect(ask()).resolves.toMatchObject({ status: 401 });
    await expect(check()).resolves.toMatchObject({ status: 401 });
    expect(shares.findReadable).not.toHaveBeenCalled();
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('translates once for a signed-in reader and reuses it for everyone after', async () => {
    const first = await ask('reader-1');
    expect(first.status).toBe(202);
    expect(first.headers.get('cache-control')).toContain('no-store');
    await ready();
    const again = await ask('reader-2');
    expect(JSON.parse(again.text)).toMatchObject({ status: 'READY', revision: 0 });
    await check('reader-3');
    await check('reader-4');
    expect(models.complete).toHaveBeenCalledTimes(1);
    expect(spent).toEqual(['reader-1']);
    // The second read is answered by Redis.
    reports.findTranslation.mockClear();
    await check('reader-5');
    expect(reports.findTranslation).not.toHaveBeenCalled();
  });

  it('never sends or returns a credential that the public view hides', async () => {
    await ask('reader-1');
    await ready();
    expect(sentPrompts.join(' ')).not.toContain('abc123');
    rows.set('fr', {
      status: 'READY',
      markdown: 'ancien https://example.org/a?access_token=abc123',
    });
    const older = await check('reader-1', 'fr');
    expect(older.text).not.toContain('abc123');
  });

  it('pays once when many readers ask at the same moment', async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, index) => ask(`reader-${String(index)}`)),
    );
    expect(answers.every((answer) => answer.status === 202)).toBe(true);
    await ready();
    expect(models.complete).toHaveBeenCalledTimes(1);
    expect(spent).toHaveLength(1);
  });

  it('stops a reader at their own day limit, and never counts a saved translation', async () => {
    settings.set('research.deepReport.translationsPerUserPerDay', 1);
    await ask('reader-1');
    await ready();
    await expect(ask('reader-1', 'fr')).resolves.toMatchObject({ status: 429 });
    await expect(ask('reader-1', 'de')).resolves.toMatchObject({ status: 202 });
    expect(models.complete).toHaveBeenCalledTimes(1);
  });

  it('never starts a translation from the status route', async () => {
    const answer = await check('reader-1');
    expect(JSON.parse(answer.text)).toMatchObject({ status: 'NONE', markdown: null });
    expect(reports.claimTranslation).not.toHaveBeenCalled();
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('answers 404 for a stopped, unknown or switched-off link, even with a saved translation', async () => {
    await ask('reader-1');
    await ready();
    linkLive = false;
    await expect(check('reader-1')).resolves.toMatchObject({ status: 404 });
    await expect(ask('reader-1')).resolves.toMatchObject({ status: 404 });
    linkLive = true;
    await expect(ask('reader-1', 'de', 'x'.repeat(43))).resolves.toMatchObject({ status: 404 });
    settings.set('research.deepShare.enabled', false);
    await expect(check('reader-1')).resolves.toMatchObject({ status: 404 });
  });

  it('is refused for an unfinished report and when translation is off', async () => {
    job.status = ResearchJobStatus.RUNNING;
    await expect(ask('reader-1')).resolves.toMatchObject({ status: 409 });
    job.status = ResearchJobStatus.COMPLETED;
    settings.set('research.deepReport.translationEnabled', false);
    await expect(ask('reader-1')).resolves.toMatchObject({ status: 409 });
    expect(models.complete).not.toHaveBeenCalled();
  });

  it('refuses a made-up language and extra fields', async () => {
    await expect(ask('reader-1', 'xx')).resolves.toMatchObject({ status: 400 });
    await expect(
      call('', { token: TOKEN, locale: 'de', userId: 'other' }, 'reader-1'),
    ).resolves.toMatchObject({ status: 400 });
  });

  it('throttles one address however it asks', async () => {
    settings.set('research.deepShare.readsPerAddressPerMinute', 10);
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      statuses.push((await check('reader-1')).status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
