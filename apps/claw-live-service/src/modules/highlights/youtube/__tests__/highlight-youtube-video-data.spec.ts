// YouTube API Services policy III.E.4: stored API data (an uploaded video's id and what YouTube
// reported about it) is refreshed or deleted within 30 days. The real youtube module over HTTP
// against the fake Google; the database is a fake.

import { Logger } from '@nestjs/common';

import { ALICE, stubYoutubeEnv, YoutubeHarness } from './support/youtube-harness';

const DAY = 24 * 60 * 60_000;
const ACCOUNT = `acc-${ALICE}`;

let world: YoutubeHarness;
let clipIds: string[];

beforeEach(async () => {
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
  world = await YoutubeHarness.start();
  await world.configureApp();
  world.linkChannel(ALICE);
  ({ clipIds } = world.seedJob(ALICE, { clips: 1 }));
});

afterEach(async () => {
  await world.stop();
  vi.restoreAllMocks();
  stubYoutubeEnv();
});

function row() {
  return world.db.highlightPublication.rows[0]!;
}

function daysAgo(count: number): Date {
  return new Date(Date.now() - count * DAY);
}

/** One uploaded and published video. */
async function published(): Promise<void> {
  const answer = await world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'key-0');
  expect(answer.status).toBe(201);
  await world.tick();
  world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'private' });
  await world.tick(new Date(Date.now() + 5 * 60_000));
  expect(row()).toMatchObject({ status: 'PUBLISHED', videoId: 'video-1' });
}

describe('a stored video id', () => {
  it('records when YouTube last confirmed it, from the upload on', async () => {
    const answer = await world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'key-0');
    expect(answer.status).toBe(201);

    await world.tick();

    expect(row()['videoId']).toBe('video-1');
    expect(row()['videoCheckedAt']).toBeInstanceOf(Date);
  });

  it('is asked about again after a week, and takes what YouTube reports now', async () => {
    await published();
    row()['videoCheckedAt'] = daysAgo(8);
    world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'public' });
    const asked = world.google.calls('videos').length;

    await world.tick();

    expect(world.google.calls('videos').length).toBeGreaterThan(asked);
    expect(row()).toMatchObject({ videoId: 'video-1', visibility: 'PUBLIC' });
    expect((row()['videoCheckedAt'] as Date).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('is not asked about while it is fresh', async () => {
    await published();
    const asked = world.google.calls('videos').length;

    await world.tick(new Date(Date.now() + 2 * DAY));

    expect(world.google.calls('videos')).toHaveLength(asked);
  });

  it('is removed once YouTube no longer lists the video, and the clip is never sent again', async () => {
    await published();
    row()['videoCheckedAt'] = daysAgo(8);
    world.google.videos.delete('video-1');

    await world.tick();

    expect(row()).toMatchObject({ status: 'PUBLISHED', videoId: null, visibility: 'PRIVATE' });
    expect(row()['videoIdRemovedAt']).toBeInstanceOf(Date);
    const view = await world.call('GET', '/highlights/youtube/accounts', { user: ALICE });
    expect(view.text).not.toContain('video-1');
  });

  it('keeps a retry refused after a turned-down video id was removed', async () => {
    const answer = await world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, 'key-0');
    expect(answer.status).toBe(201);
    await world.tick();
    world.google.videos.set('video-1', { uploadStatus: 'rejected', privacyStatus: 'private' });
    await world.tick(new Date(Date.now() + 5 * 60_000));
    expect(row()).toMatchObject({ status: 'FAILED', videoId: 'video-1' });
    row()['videoCheckedAt'] = daysAgo(26);
    world.google.videos.delete('video-1');
    await world.tick();
    expect(row()['videoId']).toBeNull();

    const retried = await world.call(
      'POST',
      `/highlights/publications/${String(row()['id'])}/retry`,
      { user: ALICE, body: {} },
    );

    expect(retried.status).toBe(409);
    expect(world.google.calls('init')).toHaveLength(1);
  });

  it('survives a YouTube outage until 25 days, then is removed', async () => {
    await published();
    row()['videoCheckedAt'] = daysAgo(24);
    world.google.fault('videos', { status: 503 });

    await world.tick();
    expect(row()['videoId']).toBe('video-1');

    row()['videoCheckedAt'] = daysAgo(26);
    world.google.fault('videos', { status: 503 });
    await world.tick(new Date(Date.now() + 2 * 60 * 60_000));
    expect(row()['videoId']).toBeNull();
  });

  it('is removed when its channel can no longer be asked', async () => {
    await published();
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REAUTH_REQUIRED';
    row()['videoCheckedAt'] = daysAgo(26);

    await world.tick();

    expect(row()['videoId']).toBeNull();
  });

  it('with no recorded check ages from when the upload was made', async () => {
    await published();
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REAUTH_REQUIRED';
    Object.assign(row(), { videoCheckedAt: null, createdAt: daysAgo(26) });

    await world.tick();

    expect(row()['videoId']).toBeNull();
  });

  it('is still removed when ENCRYPTION_KEY is gone', async () => {
    await published();
    row()['videoCheckedAt'] = daysAgo(26);
    stubYoutubeEnv('highlight-worker');

    await expect(world.tick()).resolves.toBe(0);

    expect(row()['videoId']).toBeNull();
  });
});

describe('a stored channel', () => {
  it('that nobody could check for 25 days is removed also when ENCRYPTION_KEY is gone', async () => {
    world.db.highlightYoutubeAccount.get(ACCOUNT)['lastVerifiedAt'] = daysAgo(26);
    stubYoutubeEnv('highlight-worker');

    await world.tick();

    expect(world.db.highlightYoutubeAccount.rows).toHaveLength(0);
  });
});
