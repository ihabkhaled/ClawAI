import { Logger } from '@nestjs/common';

import { ALICE, BOB, YoutubeHarness } from './support/youtube-harness';

// ADR-258: clips of a YouTube video on the user's OWN connected channel may be uploaded; anyone
// else's video is refused. The proof is videos.list through the channel's token (fake Google here).

const OWN_VIDEO = 'aaaaaaaaaaa';
const OTHER_VIDEO = 'bbbbbbbbbbb';
const MISSING_VIDEO = 'ccccccccccc';
const ACCOUNT = `acc-${ALICE}`;
const CHANNEL = `UC-${ALICE}`;
const watch = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

let world: YoutubeHarness;
let jobId: string;
let clipId: string;
const logged: string[] = [];

function youtubeJob(videoId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    platform: 'YOUTUBE',
    watchUrl: watch(videoId),
    sourceUrl: `https://youtu.be/${videoId}?si=secret-share-token`,
    ...extra,
  };
}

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
  world.google.videos.set(OWN_VIDEO, {
    uploadStatus: 'processed',
    privacyStatus: 'private',
    channelId: CHANNEL,
  });
  world.google.videos.set(OTHER_VIDEO, {
    uploadStatus: 'processed',
    privacyStatus: 'public',
    channelId: 'UC-someone-else',
  });
  ({
    jobId,
    clipIds: [clipId = ''],
  } = world.seedJob(ALICE, { clips: 2 }));
});

afterEach(async () => {
  await world.stop();
  vi.restoreAllMocks();
});

function job(): Record<string, unknown> {
  return world.db.highlightJob.get(jobId);
}

function publications() {
  return world.db.highlightPublication.rows;
}

function pointAt(videoId: string, extra: Record<string, unknown> = {}): void {
  Object.assign(job(), youtubeJob(videoId, extra));
}

describe('a YouTube-link job on the user own channel', () => {
  it('uploads one clip after YouTube names the channel as the video owner, and records the proof', async () => {
    pointAt(OWN_VIDEO);

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(201);
    expect(publications()).toHaveLength(1);
    expect(world.google.calls('videos')).toHaveLength(1);
    expect(world.google.calls('videos')[0]?.authorization).toMatch(/^Bearer /u);
    expect(job()['sourceChannelId']).toBe(CHANNEL);
  });

  it('uploads all the clips of the job with the existing job route', async () => {
    pointAt(OWN_VIDEO);

    const answer = await world.call('POST', `/highlights/jobs/${jobId}/publications`, {
      user: ALICE,
      body: world.publishBody(ACCOUNT),
      headers: { 'idempotency-key': 'key-all' },
    });

    expect(answer.status).toBe(201);
    expect(publications()).toHaveLength(2);
  });

  it('does not ask Google again once the proof is on the job', async () => {
    pointAt(OWN_VIDEO, { sourceChannelId: CHANNEL });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(201);
    expect(world.google.calls('videos')).toHaveLength(0);
  });

  it('never logs the video id or the share token of the source address', async () => {
    pointAt(OWN_VIDEO);

    await world.publish(ALICE, clipId, ACCOUNT);

    const text = logged.join('\n');
    expect(text).not.toContain(OWN_VIDEO);
    expect(text).not.toContain('secret-share-token');
  });
});

describe('a YouTube video that is not on the connected channel', () => {
  it.each([
    ["someone else's video", OTHER_VIDEO],
    ['a video YouTube does not list for this token', MISSING_VIDEO],
  ])('refuses %s and queues nothing', async (_name, videoId) => {
    pointAt(videoId);

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(422);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
    expect(publications()).toHaveLength(0);
    expect(job()['sourceChannelId']).toBeUndefined();
  });

  it('refuses a watch address that holds no video id', async () => {
    Object.assign(job(), { platform: 'YOUTUBE', watchUrl: 'https://www.youtube.com/' });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
    expect(world.google.calls('videos')).toHaveLength(0);
  });

  it('refuses a proof recorded for another channel when the video is not on this one', async () => {
    pointAt(OTHER_VIDEO, { sourceChannelId: 'UC-someone-else' });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
  });

  it('keeps refusing a YouTube address filed under another platform', async () => {
    Object.assign(job(), { watchUrl: watch(OWN_VIDEO) });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN');
    expect(world.google.calls('videos')).toHaveLength(0);
  });
});

describe('a lookup that fails', () => {
  it('says it could not be verified and never allows the upload', async () => {
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 500 });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED');
    expect(answer.body['errorCode']).not.toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
    expect(answer.body['errorCode']).not.toBe('HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED');
    expect(publications()).toHaveLength(0);
    expect(job()['sourceChannelId']).toBeUndefined();
  });

  it('asks the user to connect again when the token is refused', async () => {
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 401, reason: 'authError' });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
    expect(publications()).toHaveLength(0);
  });

  it('refuses an answer that cannot be read', async () => {
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 200, body: '<html>nope</html>' });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(publications()).toHaveLength(0);
    expect(answer.status).not.toBe(201);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED');
  });

  it('says the same when the quota of the project is used up', async () => {
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 403, reason: 'quotaExceeded' });

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED');
    expect(publications()).toHaveLength(0);
  });

  it('says it for a retry of a failed upload too', async () => {
    await world.publish(ALICE, clipId, ACCOUNT);
    Object.assign(world.db.highlightPublication.rows[0]!, { status: 'FAILED', activeKey: null });
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 500 });

    const answer = await world.call(
      'POST',
      `/highlights/publications/${String(world.db.highlightPublication.rows[0]!['id'])}/retry`,
      { user: ALICE, body: {} },
    );

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED');
  });
});

describe('a source that is not a YouTube link', () => {
  it('uploads as before and never asks YouTube who owns it', async () => {
    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(201);
    expect(world.google.calls('videos')).toHaveLength(0);
    expect(job()['sourceChannelId']).toBeUndefined();
  });
});

describe('the finished job view and the other availability questions', () => {
  it('offers the upload for a YouTube-link job or link of the own video when a channel is connected', async () => {
    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'YOUTUBE' as never, ownJob: true }),
    ).resolves.toBe('AVAILABLE');
  });

  it('hides the upload for a YouTube-link job when no channel is connected', async () => {
    await expect(
      world.port.availability({ userId: BOB, sourcePlatform: 'YOUTUBE' as never, ownJob: true }),
    ).resolves.toBe('SOURCE_IS_YOUTUBE');
  });

  it('hides the upload when the only channel needs to be connected again', async () => {
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REAUTH_REQUIRED';

    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'YOUTUBE' as never, ownJob: true }),
    ).resolves.toBe('SOURCE_IS_YOUTUBE');
  });

  it('answers SOURCE_IS_YOUTUBE to a caller that does not say it is about the own video', async () => {
    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'YOUTUBE' as never }),
    ).resolves.toBe('SOURCE_IS_YOUTUBE');
  });

  it('answers a non-YouTube source as before', async () => {
    await expect(
      world.port.availability({ userId: BOB, sourcePlatform: 'TWITCH' as never, ownJob: true }),
    ).resolves.toBe('AVAILABLE');
  });

  it('still honours the policy for a YouTube-link job with a channel', async () => {
    world.config = { ...world.config, uploadsEnabled: false };

    await expect(
      world.port.availability({ userId: ALICE, sourcePlatform: 'YOUTUBE' as never, ownJob: true }),
    ).resolves.toBe('DISABLED');
  });
});

describe('checked again before sending', () => {
  async function queueFirst(): Promise<void> {
    const answer = await world.publish(ALICE, clipId, ACCOUNT);
    expect(answer.status).toBe(201);
  }

  it('sends an owned job whose proof is stored, without asking Google', async () => {
    pointAt(OWN_VIDEO, { sourceChannelId: CHANNEL });
    await queueFirst();

    await world.tick();

    expect(world.google.uploadedBytes().length).toBeGreaterThan(0);
    expect(world.google.calls('videos')).toHaveLength(0);
  });

  it('checks a job with no stored proof once, then sends', async () => {
    await queueFirst();
    pointAt(OWN_VIDEO);

    await world.tick();

    expect(world.google.calls('videos')).toHaveLength(1);
    expect(world.google.uploadedBytes().length).toBeGreaterThan(0);
    expect(job()['sourceChannelId']).toBe(CHANNEL);
  });

  it('fails the upload when the video turns out not to be the channel', async () => {
    await queueFirst();
    pointAt(OTHER_VIDEO);

    await world.tick();

    expect(publications()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED',
    });
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('waits, and never sends, when the check cannot be made', async () => {
    await queueFirst();
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 500 });

    await world.tick();

    expect(publications()[0]?.['status']).not.toBe('FAILED');
    expect(publications()[0]?.['errorCode'] ?? null).not.toBe(
      'HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED',
    );
    expect(world.google.calls('init')).toHaveLength(0);
  });
});

describe('auto-upload of an owned YouTube-link job', () => {
  beforeEach(() => {
    Object.assign(job(), { autoUpload: true, youtubeAccountId: ACCOUNT });
  });

  it('queues the clips when the video is on the channel', async () => {
    pointAt(OWN_VIDEO);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(2);
    expect(job()['sourceChannelId']).toBe(CHANNEL);
    expect(job()['autoUploadNote'] ?? null).toBeNull();
  });

  it('queues nothing for someone else video and keeps the reason on the job (ADR-260)', async () => {
    pointAt(OTHER_VIDEO);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    expect(publications()).toHaveLength(0);
    expect(job()['autoUploadNote']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
  });

  it('keeps the reason when the delivery runs again, and still queues nothing', async () => {
    pointAt(OTHER_VIDEO);

    await world.port.enqueueForJob(jobId);
    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);

    expect(job()['autoUploadNote']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
    expect(publications()).toHaveLength(0);
  });

  it('treats a video YouTube does not list for the channel as a no', async () => {
    pointAt(MISSING_VIDEO);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    expect(job()['autoUploadNote']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED');
  });

  it('writes no note for a job that did not ask for auto-upload, nor for a source that is not YouTube', async () => {
    Object.assign(job(), { autoUpload: false });
    pointAt(OTHER_VIDEO);
    await world.port.enqueueForJob(jobId);
    expect(job()['autoUploadNote'] ?? null).toBeNull();

    Object.assign(job(), {
      autoUpload: true,
      platform: 'TWITCH',
      watchUrl: 'https://www.twitch.tv/videos/1',
      sourceUrl: 'https://www.twitch.tv/videos/1',
    });
    await world.port.enqueueForJob(jobId);
    expect(job()['autoUploadNote'] ?? null).toBeNull();
  });

  it('tries again later when the check cannot be made', async () => {
    pointAt(OWN_VIDEO);
    world.google.fault('videos', { status: 500 });

    await expect(world.port.enqueueForJob(jobId)).rejects.toMatchObject({
      code: 'HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED',
    });
    expect(publications()).toHaveLength(0);
    // Not a "no": nothing is said about the video, the delivery tries again.
    expect(job()['autoUploadNote'] ?? null).toBeNull();
  });
});
