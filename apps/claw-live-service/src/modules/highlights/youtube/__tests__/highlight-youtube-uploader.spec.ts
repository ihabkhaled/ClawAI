import { Logger } from '@nestjs/common';

import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import { ALICE, BOB, stubYoutubeEnv, TEST_KEY, YoutubeHarness } from './support/youtube-harness';

let world: YoutubeHarness;
let jobId: string;
let clipIds: string[];
const ACCOUNT = `acc-${ALICE}`;
const logged: string[] = [];

beforeEach(async () => {
  logged.length = 0;
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
      logged.push(parts.map(String).join(' '));
    });
  }
  world = await YoutubeHarness.start();
  await world.configureApp();
  world.linkChannel(ALICE);
  ({ jobId, clipIds } = world.seedJob(ALICE, { clips: 3 }));
});

afterEach(async () => {
  await world.stop();
  vi.restoreAllMocks();
});

async function queue(clip = 0, userId = ALICE, account = ACCOUNT): Promise<void> {
  const answer = await world.publish(userId, clipIds[clip] ?? '', account, `key-${String(clip)}`);
  expect(answer.status).toBe(201);
}

function row(index = 0) {
  return world.db.highlightPublication.rows[index]!;
}

/** Makes a waiting upload due again. */
function due(index = 0): void {
  row(index)['nextAttemptAt'] = null;
}

function today(userId = ALICE): unknown {
  return world.db.highlightYoutubeUserQuotaDay.rows.find(
    (entry) => entry['userId'] === userId && entry['day'] === highlightQuotaDay(new Date()),
  )?.['insertCount'];
}

const WHOLE_FILE = 'ABCDEFGHIJ';

describe('a clean upload', () => {
  it('sends every byte in chunks and ends processing, then published', async () => {
    await queue();

    await expect(world.tick()).resolves.toBe(1);

    expect(world.google.uploadedBytes().toString()).toBe(WHOLE_FILE);
    expect(world.google.calls('init')).toHaveLength(1);
    expect(world.google.calls('chunk').map((call) => call.contentRange)).toEqual([
      'bytes 0-3/10',
      'bytes 4-7/10',
      'bytes 8-9/10',
    ]);
    expect(row()).toMatchObject({
      status: 'PROCESSING',
      videoId: 'video-1',
      uploadSessionCipher: null,
      bytesSent: 10n,
      leaseOwner: null,
      attempts: 1,
    });
    expect(today()).toBe(1);
    expect(world.db.highlightYoutubeQuotaDay.rows[0]?.['insertCount']).toBe(1);

    world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'private' });
    await world.tick(new Date(Date.now() + 5 * 60_000));

    expect(row()).toMatchObject({ status: 'PUBLISHED', activeKey: expect.any(String) });
    expect(row()['publishedAt']).toBeInstanceOf(Date);
    expect(world.published).toHaveBeenCalledWith(
      'highlight.publication_finished',
      expect.objectContaining({ publicationId: row()['id'], status: 'PUBLISHED' }),
    );
    expect(row()['finishedEventPendingAt']).toBeNull();
    expect(JSON.stringify(world.published.mock.calls)).not.toContain('Title 1');
  });

  it('sends the declarations, privacy and notify choice as approved', async () => {
    await queue();

    await world.tick();

    const [session] = world.google.sessions;
    expect(session?.metadata).toEqual({
      snippet: {
        title: 'Title 1',
        description: 'What happened',
        tags: ['one', 'two words'],
        defaultLanguage: 'en',
      },
      status: {
        privacyStatus: 'private',
        selfDeclaredMadeForKids: false,
        containsSyntheticMedia: false,
      },
      paidProductPlacementDetails: { hasPaidProductPlacement: false },
    });
    expect(Object.fromEntries(session?.query ?? [])).toMatchObject({
      uploadType: 'resumable',
      part: 'snippet,status,paidProductPlacementDetails',
      notifySubscribers: 'false',
    });
  });

  it('stores the session address sealed and logs no token, secret or session', async () => {
    await queue();
    let stored = '';
    world.google.fault('chunk', { status: 503 });
    const original = world.db.highlightPublication.updateMany;
    world.db.highlightPublication.updateMany = async (args) => {
      const result = await original(args);
      stored += String(row()['uploadSessionCipher'] ?? '');
      return result;
    };

    await world.tick();

    expect(stored).not.toContain('upload_id');
    expect(stored.length).toBeGreaterThan(0);
    const text = logged.join('\n');
    for (const secret of [
      'access-',
      'refresh-',
      'upload_id',
      world.google.clientSecret,
      TEST_KEY,
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('shows what YouTube reports when account settings force private', async () => {
    await world.call('POST', `/highlights/clips/${clipIds[0] ?? ''}/publications`, {
      user: ALICE,
      body: world.publishBody(ACCOUNT, { visibility: 'PUBLIC' }),
      headers: { 'idempotency-key': 'public' },
    });
    world.google.fault('chunk', {
      status: 200,
      store: true,
      body: JSON.stringify({ id: 'video-9', status: { privacyStatus: 'private' } }),
    });

    await world.tick();

    expect(row()).toMatchObject({ videoId: 'video-9', visibility: 'PRIVATE' });
  });
});

describe('resuming', () => {
  beforeEach(async () => {
    await queue();
  });

  it('asks where it stands after a 5xx and goes on in the same session', async () => {
    world.google.fault('chunk', { status: 503 });

    await world.tick();

    expect(world.google.uploadedBytes().toString()).toBe(WHOLE_FILE);
    expect(world.google.calls('query').length).toBeGreaterThan(0);
    expect(world.google.calls('init')).toHaveLength(1);
    expect(row()['status']).toBe('PROCESSING');
  });

  it('goes on after a dropped connection', async () => {
    world.google.fault('chunk', { status: 0 });

    await world.tick();

    expect(world.google.uploadedBytes().toString()).toBe(WHOLE_FILE);
    expect(row()['status']).toBe('PROCESSING');
  });

  it('starts at byte 0 when a 308 carries no Range', async () => {
    world.google.fault('chunk', { status: 308 });

    await world.tick();

    expect(world.google.calls('chunk')[1]?.contentRange).toBe('bytes 0-3/10');
    expect(world.google.uploadedBytes().toString()).toBe(WHOLE_FILE);
  });

  it('gives up for now on a chunk YouTube never accepts', async () => {
    world.google.fault('chunk', { status: 308 }, { status: 308 }, { status: 308 });

    await world.tick();

    expect(row()).toMatchObject({ status: 'QUEUED', leaseOwner: null });
    expect(row()['uploadSessionCipher']).not.toBeNull();
    expect(row()['nextAttemptAt']).toBeInstanceOf(Date);
  });

  it('opens a new session when one is gone before the last chunk, counting it again', async () => {
    world.google.fault('chunk', { status: 404 });

    await world.tick();

    expect(world.google.calls('init')).toHaveLength(2);
    expect(today()).toBe(2);
    expect(world.google.uploadedBytes(1).toString()).toBe(WHOLE_FILE);
    expect(row()['status']).toBe('PROCESSING');
  });

  it('stops after three sessions', async () => {
    world.google.fault('chunk', { status: 404 }, { status: 404 }, { status: 404 });

    await world.tick();

    expect(world.google.calls('init')).toHaveLength(3);
    expect(row()).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_YOUTUBE_FAILED',
      activeKey: null,
    });
  });
});

describe('an unknown outcome is never retried', () => {
  /** The first two chunks succeed; the fault answers the last one. */
  function failLastChunk(...faults: Parameters<YoutubeHarness['google']['fault']>[1][]): void {
    const pass = { status: 308, store: true };
    world.google.fault(
      'chunk',
      { ...pass, headers: { range: 'bytes=0-3' } },
      { ...pass, headers: { range: 'bytes=0-7' } },
      ...faults,
    );
  }

  beforeEach(async () => {
    await queue();
  });

  it('reads the finished video back when only the last reply was lost', async () => {
    failLastChunk({ status: 0, store: true });

    await world.tick();

    expect(row()).toMatchObject({ status: 'PROCESSING', videoId: 'video-1' });
    expect(world.google.calls('init')).toHaveLength(1);
    expect(world.google.calls('chunk')).toHaveLength(3);
  });

  it('ends OUTCOME_UNKNOWN when the session is gone after the last chunk', async () => {
    failLastChunk({ status: 0 });
    world.google.fault('query', { status: 404 });

    await world.tick();
    await world.tick(new Date(Date.now() + 24 * 60 * 60_000));

    expect(row()).toMatchObject({
      status: 'OUTCOME_UNKNOWN',
      errorCode: 'HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN',
    });
    expect(row()['activeKey']).not.toBeNull();
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it.each([
    ['a 404 answers the last chunk itself', { status: 404 }],
    ['an unrecognized refusal answers the last chunk', { status: 400, reason: 'somethingNew' }],
  ])('ends OUTCOME_UNKNOWN when %s', async (_name, fault) => {
    failLastChunk(fault);

    await world.tick();

    expect(row()['status']).toBe('OUTCOME_UNKNOWN');
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it('ends FAILED when YouTube names why it refused the last chunk', async () => {
    failLastChunk({ status: 400, reason: 'invalidTitle' });

    await world.tick();

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: 'HIGHLIGHT_CLIP_TEXT_INVALID' });
  });

  it('ends OUTCOME_UNKNOWN when a success carries no video id', async () => {
    failLastChunk({ status: 201, body: '<html>proxy</html>' });
    world.google.fault(
      'query',
      { status: 200, body: '{}' },
      { status: 200, body: '{}' },
      { status: 200, body: '{}' },
    );

    await world.tick();

    expect(row()['status']).toBe('OUTCOME_UNKNOWN');
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it('keeps only asking while Google stays down, and cancel is refused', async () => {
    failLastChunk({ status: 503 });
    world.google.fault('query', ...Array.from({ length: 8 }, () => ({ status: 503 })));

    await world.tick();

    expect(row()).toMatchObject({ status: 'QUEUED', bytesSent: 10n, totalBytes: 10n });
    const cancel = await world.call(
      'POST',
      `/highlights/publications/${String(row()['id'])}/cancel`,
      { user: ALICE, body: {} },
    );
    expect(cancel.status).toBe(409);

    world.google.sessions[0]!.gone = true;
    due();
    // The content was already sent, so nothing is checked again and nothing is sent again.
    world.attested.mockResolvedValue(false);
    await world.tick();

    expect(row()['status']).toBe('OUTCOME_UNKNOWN');
    expect(world.google.calls('init')).toHaveLength(1);
    expect(world.google.calls('chunk')).toHaveLength(3);
  });

  it('only asks after a crash that followed the last chunk', async () => {
    failLastChunk({ status: 503, store: true });
    world.google.fault('query', ...Array.from({ length: 8 }, () => ({ status: 503 })));
    await world.tick();
    // A dead holder: still UPLOADING with an expired lease.
    Object.assign(row(), {
      status: 'UPLOADING',
      leaseOwner: 'dead-replica',
      leaseExpiresAt: new Date(Date.now() - 1000),
    });

    await world.tick();

    expect(row()).toMatchObject({ status: 'PROCESSING', videoId: 'video-1' });
    expect(world.google.calls('chunk')).toHaveLength(3);
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it('is unknown, not sent again, when the stored session cannot be opened', async () => {
    Object.assign(row(), { uploadSessionCipher: 'tampered', totalBytes: 10n, bytesSent: 10n });

    await world.tick();

    expect(row()['status']).toBe('OUTCOME_UNKNOWN');
    expect(world.google.calls('init')).toHaveLength(0);
  });
});

describe('refusals', () => {
  beforeEach(async () => {
    await queue();
  });

  it('holds the whole project until the reset on quotaExceeded', async () => {
    world.google.fault('init', { status: 403, reason: 'quotaExceeded' });

    await world.tick();

    expect(row()).toMatchObject({
      status: 'WAITING_QUOTA',
      errorCode: 'HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED',
    });
    expect((row()['nextAttemptAt'] as Date).getTime()).toBeGreaterThan(Date.now());
    expect(world.db.highlightYoutubeQuotaDay.rows[0]?.['insertCount']).toBe(
      world.config.youtubeDailyInsertCap,
    );
  });

  it('holds every upload of a channel for a day on uploadLimitExceeded', async () => {
    await queue(1);
    world.google.fault('init', { status: 400, reason: 'uploadLimitExceeded' });

    await world.tick();

    for (const index of [0, 1]) {
      expect(row(index)).toMatchObject({
        status: 'WAITING_QUOTA',
        errorCode: 'HIGHLIGHT_YOUTUBE_DAILY_LIMIT',
      });
    }
  });

  it.each([
    [401, 'youtubeSignupRequired', 'HIGHLIGHT_YOUTUBE_NO_CHANNEL'],
    [403, 'forbidden', 'HIGHLIGHT_YOUTUBE_REJECTED'],
    [400, 'invalidTags', 'HIGHLIGHT_CLIP_TEXT_INVALID'],
    [400, 'neverHeardOfIt', 'HIGHLIGHT_YOUTUBE_FAILED'],
  ])('ends FAILED on %i %s', async (status, reason, code) => {
    world.google.fault('init', { status, reason });

    await world.tick();

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: code, activeKey: null });
  });

  it.each([
    [429, 'rateLimitExceeded'],
    [503, 'backendError'],
  ])('waits and tries later on %i', async (status, reason) => {
    world.google.fault('init', { status, reason });

    await world.tick();

    expect(row()).toMatchObject({ status: 'QUEUED', errorCode: null });
    expect((row()['nextAttemptAt'] as Date).getTime()).toBeGreaterThan(Date.now() + 30_000);
  });

  it('asks the user to connect again when the grant is dead, once', async () => {
    await queue(1);
    world.google.refreshTokens.clear();

    await world.tick();
    due(0);
    await world.tick();

    expect(world.db.highlightYoutubeAccount.get(ACCOUNT)['status']).toBe('REAUTH_REQUIRED');
    for (const index of [0, 1]) {
      expect(row(index)).toMatchObject({
        status: 'QUEUED',
        errorCode: 'HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED',
      });
    }
    const notices = world.published.mock.calls.filter(
      ([pattern]) => pattern === 'user.notification_requested',
    );
    expect(notices).toEqual([
      [
        'user.notification_requested',
        {
          dedupeKey: `hl-yt-reauth:${ACCOUNT}:0`,
          userId: ALICE,
          kind: 'YOUTUBE_REAUTH_REQUIRED',
          link: '/highlights?panel=youtube',
          params: {},
        },
      ],
    ]);
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('keeps a replacement refresh token', async () => {
    world.google.rotateRefreshTo = 'refresh-rotated';
    const before = String(world.db.highlightYoutubeAccount.get(ACCOUNT)['refreshTokenCipher']);

    await world.tick();

    const account = world.db.highlightYoutubeAccount.get(ACCOUNT);
    expect(account['refreshTokenCipher']).not.toBe(before);
    expect(account['tokenVersion']).toBe(1);
    expect(row()['status']).toBe('PROCESSING');
  });

  it('never follows a session address on another host', async () => {
    world.google.locationOverride = 'https://evil.example/upload/youtube/v3/videos?upload_id=1';

    await world.tick();

    expect(row()['status']).toBe('FAILED');
    expect(world.google.calls('chunk')).toHaveLength(0);
  });
});

describe('checked again before every upload', () => {
  beforeEach(async () => {
    await queue();
  });

  it.each([
    [
      'the attestation is gone',
      () => world.attested.mockResolvedValue(false),
      'HIGHLIGHT_RIGHTS_REQUIRED',
    ],
    [
      'the source turns out to be a YouTube link that is not on the channel',
      () => Object.assign(world.db.highlightJob.get(jobId), { platform: 'YOUTUBE' }),
      'HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED',
    ],
    [
      'the user lost the permission',
      () => world.permissions.set(ALICE, []),
      'HIGHLIGHT_PLAN_NOT_ALLOWED',
    ],
    [
      'the clip was deleted',
      () => Object.assign(world.db.highlightClip.get(clipIds[0] ?? ''), { status: 'DELETED' }),
      'HIGHLIGHT_CLIP_NOT_READY',
    ],
    ['the file is gone', () => world.db.highlightAsset.rows.splice(0), 'HIGHLIGHT_ASSET_MISSING'],
  ])('fails when %s, without calling YouTube', async (_name, change, code) => {
    change();

    await world.tick();

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: code });
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('waits when a check cannot be answered', async () => {
    world.attested.mockRejectedValue(new Error('database down'));

    await world.tick();

    expect(row()['status']).toBe('QUEUED');
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it.each([
    ['the feature', { featureEnabled: false }],
    ['the kill switch', { killSwitch: true }],
    ['the upload switch', { uploadsEnabled: false }],
  ])('starts nothing while %s is closed', async (_name, change) => {
    Object.assign(world.config, change);

    await expect(world.tick()).resolves.toBe(0);

    expect(row()['status']).toBe('QUEUED');
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('stops between chunks when the kill switch is set, then resumes the same session', async () => {
    world.google.fault('chunk', { status: 308, store: true, headers: { range: 'bytes=0-3' } });
    const original = world.db.highlightPublication.updateMany;
    let switched = false;
    world.db.highlightPublication.updateMany = async (args) => {
      if (!switched && (args.data as Record<string, unknown>)['bytesSent'] === 4n) {
        switched = true;
        world.config.killSwitch = true;
      }
      return original(args);
    };

    await world.tick();

    expect(row()).toMatchObject({ status: 'QUEUED', bytesSent: 4n, leaseOwner: null });
    expect(world.google.calls('chunk')).toHaveLength(1);

    world.config.killSwitch = false;
    await world.tick();

    expect(row()['status']).toBe('PROCESSING');
    expect(world.google.calls('init')).toHaveLength(1);
    expect(world.google.uploadedBytes().toString()).toBe(WHOLE_FILE);
  });

  it('writes nothing once a cancel fenced it off', async () => {
    const original = world.db.highlightPublication.updateMany;
    world.db.highlightPublication.updateMany = async (args) => {
      if ((args.data as Record<string, unknown>)['bytesSent'] === 4n) {
        await world.port.cancelForJob(jobId);
      }
      return original(args);
    };

    await world.tick();

    expect(row()).toMatchObject({ status: 'CANCELLED', videoId: null });
    expect(world.google.calls('chunk')).toHaveLength(1);
  });
});

describe('quota, fairness and concurrency', () => {
  it("stops at the user's daily cap and leaves the project count alone", async () => {
    world.config.userDailyUploadCap = 1;
    await queue(0);
    await queue(1);

    await world.tick();
    await world.tick();

    expect(row(0)['status']).toBe('PROCESSING');
    expect(row(1)).toMatchObject({
      status: 'WAITING_QUOTA',
      errorCode: 'HIGHLIGHT_YOUTUBE_DAILY_LIMIT',
    });
    expect(world.db.highlightYoutubeQuotaDay.rows[0]?.['insertCount']).toBe(1);
    expect(today()).toBe(1);
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it('stops at the project cap', async () => {
    world.config.youtubeDailyInsertCap = 0;
    await queue();

    await world.tick();

    expect(row()).toMatchObject({
      status: 'WAITING_QUOTA',
      errorCode: 'HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED',
    });
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('runs one upload per channel', async () => {
    await queue(0);
    await queue(1);

    await expect(world.tick()).resolves.toBe(1);
    await expect(world.tick()).resolves.toBe(1);
  });

  it('runs two at most, and the user with fewer uploads today goes first', async () => {
    await queue(0);
    world.linkChannel(ALICE, 'UC-second', 'acc-second');
    await queue(1, ALICE, 'acc-second');
    world.linkChannel(BOB);
    const bob = world.seedJob(BOB);
    await world.publish(BOB, bob.clipIds[0] ?? '', `acc-${BOB}`, 'bob');
    world.db.highlightYoutubeUserQuotaDay.add({
      userId: ALICE,
      day: highlightQuotaDay(new Date()),
      insertCount: 3,
    });

    await expect(world.tick()).resolves.toBe(2);

    expect(row(2)['status']).toBe('PROCESSING');
  });

  it('does not claim over another replica that holds both slots', async () => {
    await queue();
    for (const id of ['other-1', 'other-2']) {
      world.db.highlightPublication.add({
        id,
        userId: BOB,
        accountId: id,
        status: 'UPLOADING',
        leaseOwner: 'other',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      });
    }

    await expect(world.tick()).resolves.toBe(0);
    expect(row()['status']).toBe('QUEUED');
  });
});

describe('expiry and processing', () => {
  it('ends an upload that waited seven days, keeping its reason', async () => {
    await queue();
    world.config.uploadsEnabled = false;
    row()['errorCode'] = 'HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED';

    await world.tick(new Date(Date.now() + 8 * 24 * 60 * 60_000));

    expect(row()).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_YOUTUBE_QUOTA_EXHAUSTED',
      activeKey: null,
    });
  });

  it.each([
    [{ uploadStatus: 'rejected', privacyStatus: 'private' }, 'HIGHLIGHT_YOUTUBE_REJECTED'],
    [{ uploadStatus: 'failed', privacyStatus: 'private' }, 'HIGHLIGHT_YOUTUBE_FAILED'],
    [null, 'HIGHLIGHT_YOUTUBE_FAILED'],
  ])('shows a video YouTube turned down (%o)', async (video, code) => {
    await queue();
    await world.tick();
    if (video === null) world.google.videos.delete('video-1');
    else world.google.videos.set('video-1', video);

    await world.tick(new Date(Date.now() + 5 * 60_000));

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: code, videoId: 'video-1' });
  });

  it('asks less often while processing and hands over after nine days', async () => {
    await queue();
    await world.tick();
    await world.tick(new Date(Date.now() + 5 * 60_000));
    const asked = world.google.calls('videos').length;
    await world.tick(new Date(Date.now() + 5 * 60_000 + 1000));
    expect(world.google.calls('videos')).toHaveLength(asked);

    await world.tick(new Date(Date.now() + 10 * 24 * 60 * 60_000));

    expect(row()['status']).toBe('OUTCOME_UNKNOWN');
  });

  it('retries a finished event the broker refused', async () => {
    await queue();
    await world.tick();
    world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'private' });
    world.published.mockRejectedValueOnce(new Error('broker down'));

    await world.tick(new Date(Date.now() + 5 * 60_000));
    expect(row()['finishedEventPendingAt']).toBeInstanceOf(Date);
    await world.tick(new Date(Date.now() + 30 * 60_000));

    expect(row()['finishedEventPendingAt']).toBeNull();
  });

  it('checks a channel weekly and disconnects one it could not check for 25 days', async () => {
    const account = world.db.highlightYoutubeAccount.get(ACCOUNT);
    const days = (count: number) => new Date(Date.now() - count * 24 * 60 * 60_000);
    Object.assign(account, { lastVerifiedAt: days(8), updatedAt: days(8), channelTitle: 'Old' });

    await world.tick();
    expect(world.db.highlightYoutubeAccount.get(ACCOUNT)['channelTitle']).toBe(
      `Channel UC-${ALICE}`,
    );

    Object.assign(account, { lastVerifiedAt: days(26) });
    await world.tick();
    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });
});

describe('regressions found in review', () => {
  it('checks again before sending more bytes of an upload whose last chunk was lost', async () => {
    await queue();
    world.google.fault(
      'chunk',
      { status: 308, store: true, headers: { range: 'bytes=0-3' } },
      { status: 308, store: true, headers: { range: 'bytes=0-7' } },
      { status: 503 },
    );
    world.google.fault('query', ...Array.from({ length: 8 }, () => ({ status: 503 })));
    await world.tick();
    expect(row()).toMatchObject({ status: 'QUEUED', bytesSent: 10n });

    // YouTube now says the last chunk never arrived, and the rights are gone.
    world.attested.mockResolvedValue(false);
    due();
    await world.tick();

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: 'HIGHLIGHT_RIGHTS_REQUIRED' });
    expect(world.google.calls('chunk')).toHaveLength(3);
    expect(world.google.uploadedBytes().toString()).toBe('ABCDEFGH');
  });

  it('checks a busy channel whose row was just written, instead of removing it at 25 days', async () => {
    const days = (count: number) => new Date(Date.now() - count * 24 * 60 * 60_000);
    Object.assign(world.db.highlightYoutubeAccount.get(ACCOUNT), {
      lastVerifiedAt: days(24),
      // A token refresh has just touched the row.
      updatedAt: new Date(),
      channelTitle: 'Old',
    });

    await world.tick();

    expect(world.db.highlightYoutubeAccount.get(ACCOUNT)['channelTitle']).toBe(
      `Channel UC-${ALICE}`,
    );
  });

  it('asks again about a failing channel only after an hour', async () => {
    const days = (count: number) => new Date(Date.now() - count * 24 * 60 * 60_000);
    world.db.highlightYoutubeAccount.get(ACCOUNT)['lastVerifiedAt'] = days(8);
    world.google.fault('channels', { status: 503 });

    await world.tick();
    await world.tick(new Date(Date.now() + 60_000));
    expect(world.google.calls('channels')).toHaveLength(1);

    await world.tick(new Date(Date.now() + 2 * 60 * 60_000));
    expect(world.google.calls('channels')).toHaveLength(2);
  });

  it.each(['quotaExceeded', 'uploadLimitExceeded'])(
    'does not count a session YouTube never opened (%s) against the three',
    async (reason) => {
      await queue();
      world.google.fault('init', { status: 403, reason });

      await world.tick();

      expect(row()).toMatchObject({ status: 'WAITING_QUOTA', attempts: 0 });
    },
  );

  it('answers two identical requests sent at once with one upload', async () => {
    const answers = await Promise.all([
      world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'same'),
      world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'same'),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
    expect(world.db.highlightPublication.rows).toHaveLength(1);
  });

  it('refuses one key used for two clips at once', async () => {
    const answers = await Promise.all([
      world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'same'),
      world.publish(ALICE, clipIds[1] ?? '', ACCOUNT, 'same'),
    ]);

    for (const [index, answer] of answers.entries()) {
      if (answer.status === 201) {
        expect(answer.body['items']).toMatchObject([{ clipId: clipIds[index] }]);
      } else {
        expect(answer.status).toBe(409);
      }
    }
  });
});

describe('roles and keys', () => {
  it('starts its timer for api and all, never for the worker', () => {
    const timers = vi.spyOn(globalThis, 'setInterval');
    for (const role of ['api', 'all']) {
      stubYoutubeEnv(role);
      world.uploader.onModuleInit();
    }
    expect(timers).toHaveBeenCalledTimes(2);
    for (const result of timers.mock.results) clearInterval(result.value as NodeJS.Timeout);
    timers.mockClear();

    stubYoutubeEnv('highlight-worker');
    world.uploader.onModuleInit();

    expect(timers).not.toHaveBeenCalled();
    stubYoutubeEnv();
  });

  it('does nothing without ENCRYPTION_KEY, while cancel still writes', async () => {
    await queue();
    stubYoutubeEnv('highlight-worker');

    await expect(world.tick()).resolves.toBe(0);
    await world.port.cancelForJob(jobId);

    expect(row()['status']).toBe('CANCELLED');
    stubYoutubeEnv();
  });

  it('puts its uploads back on shutdown', async () => {
    await queue();
    world.google.fault('chunk', { status: 503, headers: { 'retry-after': '1' } });

    await world.uploader.tick();
    await world.uploader.onModuleDestroy();

    expect(row()['leaseOwner']).toBeNull();
    expect(['QUEUED', 'PROCESSING']).toContain(row()['status']);
    await expect(world.uploader.tick()).resolves.toBe(0);
  });
});
