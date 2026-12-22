import { performance } from 'node:perf_hooks';

import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import {
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_RIGHTS_PORT,
  HIGHLIGHT_USER_PURGE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightJobsModule } from '../../jobs/highlight-jobs.module';
import { HighlightPolicyModule } from '../../policy/highlight-policy.module';
import { HighlightRetentionModule } from '../../retention/highlight-retention.module';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeModule } from '../highlight-youtube.module';
import { HighlightPublicationPortService } from '../services/highlight-publication-port.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightYoutubeTokenService } from '../services/highlight-youtube-token.service';
import {
  highlightGoogleFailure,
  highlightGoogleReason,
  highlightJson,
  highlightNextOffset,
  highlightRetryAfterMs,
  toHighlightRemoteVideo,
} from '../utilities/highlight-google-parse.utility';
import {
  highlightNextQuotaReset,
  highlightRequeueAt,
  orderHighlightUploads,
} from '../utilities/highlight-upload-schedule.utility';
import {
  highlightRefreshTokenAad,
  highlightSessionAad,
} from '../utilities/highlight-youtube-aad.utility';
import {
  highlightTagList,
  highlightYoutubeTagsLength,
  isHighlightYoutubeSource,
  isHighlightYoutubeText,
} from '../utilities/highlight-youtube-content.utility';
import { isHighlightSessionUrl } from '../utilities/highlight-youtube-oauth.utility';
import { highlightChannelTitle } from '../utilities/highlight-youtube-view.utility';
import { ALICE, stubYoutubeEnv, YoutubeHarness } from './support/youtube-harness';

const MEGABYTE = 1_048_576;
const BUDGET_MS = 250;

function timed(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe('untrusted text from Google and from stored sources is read in bounded time', () => {
  const pumps = [
    '9'.repeat(MEGABYTE),
    `bytes=0-${'9'.repeat(MEGABYTE)}`,
    ','.repeat(MEGABYTE),
    '"a b",'.repeat(MEGABYTE / 6),
    ' '.repeat(MEGABYTE),
    '<a'.repeat(MEGABYTE / 2),
    '[['.repeat(MEGABYTE / 2),
    '.'.repeat(MEGABYTE),
    `https://${'a.'.repeat(MEGABYTE / 2)}`,
    '\u{1F600}'.repeat(MEGABYTE / 4),
  ];
  const source = (url: string) => ({ platform: 'TWITCH', watchUrl: url, sourceUrl: url }) as const;
  const readers: [string, (text: string) => unknown][] = [
    ['Range header', highlightNextOffset],
    ['Retry-After header', highlightRetryAfterMs],
    ['error reason', (text) => highlightGoogleReason(text.slice(0, 256 * 1024))],
    ['video body', (text) => toHighlightRemoteVideo(highlightJson(text.slice(0, 256 * 1024)))],
    ['tag count', (text) => highlightYoutubeTagsLength(highlightTagList(text.slice(0, 5000)))],
    ['clip text', (text) => isHighlightYoutubeText({ title: text, description: text, tags: text })],
    ['source address', (text) => isHighlightYoutubeSource(source(text))],
    ['session address', (text) => isHighlightSessionUrl(text, 'https://www.googleapis.com')],
    ['channel title', (text) => highlightChannelTitle(text, 100)],
  ];

  it.each(readers)('%s', (_name, read) => {
    for (const pump of pumps) expect(timed(() => read(pump))).toBeLessThan(BUDGET_MS);
  });
});

describe('Google answers', () => {
  it.each([
    ['bytes=0-524287', 524_288],
    [null, 0],
    ['bytes=5-9', null],
    ['bytes=0-', null],
    ['bytes=0--1', null],
  ])('Range %s', (header, next) => {
    expect(highlightNextOffset(header)).toBe(next);
  });

  it('keeps only a plain reason word', () => {
    expect(highlightGoogleReason('{"error":"invalid_grant"}')).toBe('invalid_grant');
    expect(highlightGoogleReason('{"error":{"errors":[{"reason":"quotaExceeded"}]}}')).toBe(
      'quotaExceeded',
    );
    expect(highlightGoogleReason('{"error":"Bad token ya29 for user"}')).toBeNull();
    expect(highlightGoogleReason('not json')).toBeNull();
  });

  it.each([
    [503, 'forbidden', HighlightYoutubeFailure.TRANSIENT],
    [401, 'youtubeSignupRequired', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
    [401, null, HighlightYoutubeFailure.AUTH],
    [429, null, HighlightYoutubeFailure.RATE_LIMITED],
    [400, 'unauthorized_client', HighlightYoutubeFailure.AUTH],
    [418, 'constructor', HighlightYoutubeFailure.UNRECOGNIZED],
  ])('classifies %i %s', (status, reason, failure) => {
    expect(highlightGoogleFailure(status, reason)).toBe(failure);
  });

  it.each([
    ['https://www.googleapis.com/upload/youtube/v3/videos?upload_id=x', true],
    ['http://www.googleapis.com/upload/youtube/v3/videos?upload_id=x', false],
    ['https://www.googleapis.com.evil.example/upload/youtube/v3/videos', false],
    ['https://user:pw@www.googleapis.com/upload/youtube/v3/videos', false],
    ['https://www.googleapis.com/youtube/v3/channels', false],
    ['https://www.googleapis.com:8443/upload/youtube/v3/videos', false],
    ['/upload/youtube/v3/videos', false],
  ])('session address %s', (url, allowed) => {
    expect(isHighlightSessionUrl(url, 'https://www.googleapis.com')).toBe(allowed);
  });
});

describe('clip text as YouTube counts it', () => {
  const text = (change: Partial<Record<'title' | 'description' | 'tags', string>>) => ({
    title: 'T',
    description: '',
    tags: '',
    ...change,
  });

  it('counts the title in code points and the description in bytes', () => {
    expect(isHighlightYoutubeText(text({ title: '\u{1F600}'.repeat(100) }))).toBe(true);
    expect(isHighlightYoutubeText(text({ title: '\u{1F600}'.repeat(101) }))).toBe(false);
    expect(isHighlightYoutubeText(text({ description: 'é'.repeat(2500) }))).toBe(true);
    expect(isHighlightYoutubeText(text({ description: 'é'.repeat(2501) }))).toBe(false);
  });

  it('counts commas and the quotes of a spaced tag', () => {
    expect(highlightYoutubeTagsLength(['Foo-Baz'])).toBe(7);
    expect(highlightYoutubeTagsLength(['Foo Baz'])).toBe(9);
    expect(highlightYoutubeTagsLength(['a', 'b c'])).toBe(7);
  });

  it('refuses angle brackets anywhere and an empty title', () => {
    for (const change of [{ title: '<b>' }, { description: 'a > b' }, { tags: 'x<y' }]) {
      expect(isHighlightYoutubeText(text(change))).toBe(false);
    }
    expect(isHighlightYoutubeText(text({ title: '  ' }))).toBe(false);
  });

  it.each([
    ['https://www.youtube.com/watch?v=1', true],
    ['https://M.YouTube.com./watch?v=1', true],
    ['https://music.youtube-nocookie.com/embed/1', true],
    ['https://notyoutube.com/watch', false],
    ['https://example.com/?u=youtube.com', false],
  ])('knows a YouTube address: %s', (url, youtube) => {
    expect(isHighlightYoutubeSource({ platform: 'TWITCH', watchUrl: url, sourceUrl: url })).toBe(
      youtube,
    );
  });
});

describe('the Pacific quota reset across both clock changes', () => {
  it.each([
    ['2026-11-29T08:00:00.000Z', '2026-11-30T08:05:00.000Z'],
    ['2026-03-07T20:00:00.000Z', '2026-03-08T08:05:00.000Z'],
    ['2026-03-08T12:00:00.000Z', '2026-03-09T07:05:00.000Z'],
    ['2026-11-01T06:59:59.999Z', '2026-11-01T07:05:00.000Z'],
    ['2026-11-01T12:00:00.000Z', '2026-11-02T08:05:00.000Z'],
  ])('%s resets at %s', (now, reset) => {
    expect(highlightNextQuotaReset(new Date(now)).toISOString()).toBe(reset);
  });

  it('waits between a minute and an hour before another try', () => {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const wait = (age: number) =>
      highlightRequeueAt(new Date(now.getTime() - age), now).getTime() - now.getTime();

    expect(wait(0)).toBe(60_000);
    expect(wait(40 * 60_000)).toBe(10 * 60_000);
    expect(wait(7 * 24 * 60 * 60_000)).toBe(60 * 60_000);
  });
});

describe('fair order', () => {
  const candidate = (id: string, userId: string, minute: number) => ({
    id,
    userId,
    accountId: id,
    status: 'QUEUED' as const,
    generation: 0,
    createdAt: new Date(Date.UTC(2026, 10, 29, 0, minute)),
    publishAt: null,
  });

  it('serves the fewest uploads, then the longest unserved, then the oldest', () => {
    const order = orderHighlightUploads(
      [
        candidate('busy', 'busy', 0),
        candidate('recent', 'recent', 1),
        candidate('waited', 'waited', 2),
        candidate('new-late', 'new', 4),
        candidate('new-early', 'new', 3),
      ],
      new Map([
        ['busy', { insertCount: 5, lastServedAt: new Date(0) }],
        ['recent', { insertCount: 1, lastServedAt: new Date(2000) }],
        ['waited', { insertCount: 1, lastServedAt: new Date(1000) }],
      ]),
    );

    expect(order.map((item) => item.id)).toEqual([
      'new-early',
      'new-late',
      'waited',
      'recent',
      'busy',
    ]);
  });
});

describe('sealing and token refresh', () => {
  let world: YoutubeHarness;

  beforeEach(async () => {
    world = await YoutubeHarness.start();
    await world.configureApp();
    world.linkChannel(ALICE);
  });

  afterEach(async () => {
    await world.stop();
  });

  it('opens a sealed value only for the row and user it was sealed for', () => {
    const sealer = world.testing.get(HighlightSecretSealerService);
    const sealed = sealer.seal('value', highlightRefreshTokenAad('user-a', 'UC1'));

    expect(sealer.open(sealed, highlightRefreshTokenAad('user-a', 'UC1'))).toBe('value');
    expect(sealer.open(sealed, highlightRefreshTokenAad('user-b', 'UC1'))).toBeNull();
    expect(sealer.open(sealed, highlightRefreshTokenAad('user-a', 'UC2'))).toBeNull();
    expect(sealer.open(sealed, highlightSessionAad('user-a', 'UC1'))).toBeNull();
    expect(
      sealer.open(`${sealed.slice(0, -4)}AAAA`, highlightRefreshTokenAad('user-a', 'UC1')),
    ).toBeNull();
  });

  it('cannot use a refresh token moved onto another user', async () => {
    world.db.highlightYoutubeAccount.get(`acc-${ALICE}`)['userId'] = 'intruder';

    const result = await world.testing
      .get(HighlightYoutubeTokenService)
      .accessToken(`acc-${ALICE}`, false);

    expect(result.kind).toBe(HighlightYoutubeResultKind.FAILED);
    expect(world.google.calls('token')).toHaveLength(0);
  });

  it('refreshes once for callers that ask together, then answers from memory', async () => {
    const tokens = world.testing.get(HighlightYoutubeTokenService);

    const [first, second] = await Promise.all([
      tokens.accessToken(`acc-${ALICE}`, false),
      tokens.accessToken(`acc-${ALICE}`, false),
    ]);
    const third = await tokens.accessToken(`acc-${ALICE}`, false);

    expect(first).toEqual(second);
    expect(third).toEqual(first);
    expect(world.google.calls('token')).toHaveLength(1);
  });

  it('waits a bounded time for another replica that holds the refresh lease', async () => {
    world.db.highlightYoutubeAccount.get(`acc-${ALICE}`)['refreshLeaseExpiresAt'] = new Date(
      Date.now() + 60_000,
    );

    const result = await world.testing
      .get(HighlightYoutubeTokenService)
      .accessToken(`acc-${ALICE}`, false);

    expect(result).toMatchObject({ failure: HighlightYoutubeFailure.TRANSIENT });
    expect(world.google.calls('token')).toHaveLength(0);
  });
});

describe('real Nest wiring with the jobs and retention modules', () => {
  it('provides the publication port both ways without a dependency cycle', async () => {
    stubYoutubeEnv();
    const outside = [
      { provide: PrismaService, useValue: {} },
      { provide: LIVE_REDIS_CLIENT, useValue: {} },
      { provide: RabbitMQService, useValue: {} },
      { provide: ENTITLEMENTS_ADAPTER, useValue: {} },
    ];
    const { Global, Module } = await import('@nestjs/common');
    class Outside {}
    Global()(Outside);
    Module({ providers: outside, exports: outside.map((provider) => provider.provide) })(Outside);

    const testing = await Test.createTestingModule({
      imports: [
        Outside,
        HighlightPolicyModule,
        HighlightJobsModule,
        HighlightRetentionModule,
        HighlightYoutubeModule,
      ],
    }).compile();

    expect(testing.get(HIGHLIGHT_PUBLICATION_PORT, { strict: false })).toBeInstanceOf(
      HighlightPublicationPortService,
    );
    expect(testing.get(HIGHLIGHT_RIGHTS_PORT, { strict: false })).toBeDefined();
    const purge = testing.get(HIGHLIGHT_USER_PURGE_PORT, { strict: false }) as {
      publications?: unknown;
    };
    expect(purge.publications).toBeInstanceOf(HighlightPublicationPortService);
    vi.unstubAllEnvs();
  });
});
