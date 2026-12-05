import { Logger } from '@nestjs/common';

import { ALICE, BOB, YoutubeHarness } from './support/youtube-harness';

// ADR-260 amendment: `GET /highlights/youtube/live-streams` lists the connected channel's FINISHED
// live streams through liveBroadcasts.list (fake Google here), with the channel's own token. Only a
// processed recording the API returns for that channel is offered. Nothing is stored.

const ACCOUNT = `acc-${ALICE}`;
const CHANNEL = `UC-${ALICE}`;
const URL_PATH = '/highlights/youtube/live-streams';
const streamId = (index: number): string => `s${String(index).padStart(10, '0')}`;

let world: YoutubeHarness;
const logged: string[] = [];

type Page = {
  items: Array<Record<string, unknown>>;
  nextCursor: string | null;
  liveStreamingNotEnabled?: boolean;
};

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
});

afterEach(async () => {
  await world.stop();
  vi.restoreAllMocks();
});

/** `count` finished, processed streams of the channel, each with a title and a length. */
function streams(count: number, channelId = CHANNEL): string[] {
  const ids = Array.from({ length: count }, (_unused, index) => streamId(index + 1));
  for (const [index, id] of ids.entries()) {
    world.google.videos.set(id, {
      uploadStatus: 'processed',
      privacyStatus: 'public',
      channelId,
      title: `Stream ${String(index + 1)}`,
      duration: `PT${String(index + 1)}H`,
    });
  }
  world.google.broadcasts.set(channelId, ids);
  return ids;
}

/** Changes what videos.list answers for one stream. */
function change(id: string, patch: Record<string, string>): void {
  const video = world.google.videos.get(id);
  if (video !== undefined) world.google.videos.set(id, { ...video, ...patch });
}

function list(query = '', user: string = ALICE) {
  return world.call('GET', `${URL_PATH}${query}`, { user });
}

const idsOf = (page: Page): unknown[] => page.items.map((item) => item['videoId']);

describe('listing the finished live streams of the connected channel', () => {
  it('answers a first page with title and length, and a cursor for the next', async () => {
    const ids = streams(30);

    const answer = await list();

    expect(answer.status).toBe(200);
    const page = answer.body as unknown as Page;
    expect(page.items).toHaveLength(25);
    expect(page.items[0]).toEqual({ videoId: ids[0], title: 'Stream 1', durationSeconds: 3600 });
    expect(page.nextCursor).toEqual(expect.any(String));
    expect(page.liveStreamingNotEnabled).toBeUndefined();
  });

  it('pages on with the cursor, and the last page has none', async () => {
    const ids = streams(30);
    const first = (await list()).body as unknown as Page;

    const second = (await list(`?cursor=${String(first.nextCursor)}`)).body as unknown as Page;

    expect(idsOf(second)).toEqual(ids.slice(25));
    expect(second.nextCursor).toBeNull();
  });

  it('asks for completed broadcasts with exactly one filter', async () => {
    streams(2);

    await list();

    const asked = new URLSearchParams(world.google.calls('livebroadcasts')[0]?.search ?? '');
    expect(asked.get('broadcastStatus')).toBe('completed');
    expect(asked.has('mine')).toBe(false);
    expect(asked.has('id')).toBe(false);
    expect(asked.get('maxResults')).toBe('25');
  });

  it('costs about three quota units a page, all with the own token', async () => {
    streams(3);

    await list();

    for (const route of ['channels', 'livebroadcasts', 'videos'] as const) {
      expect(world.google.calls(route)).toHaveLength(1);
      expect(world.google.calls(route)[0]?.authorization).toMatch(/^Bearer access-/u);
    }
    expect(world.google.calls('playlistitems')).toHaveLength(0);
  });

  it('offers each stream once even when Google names it twice', async () => {
    const ids = streams(2);
    world.google.broadcasts.set(CHANNEL, [...ids, ...ids]);

    const page = (await list()).body as unknown as Page;

    expect(idsOf(page)).toEqual(ids);
  });

  it('leaves out a recording that is gone, unprocessed, without a length or of another channel', async () => {
    const [gone = '', processing = '', empty = '', foreign = '', good = ''] = streams(5);
    world.google.videos.delete(gone);
    change(processing, { uploadStatus: 'uploaded' });
    change(empty, { duration: 'P0D' });
    change(foreign, { channelId: 'UC-someone-else' });

    const page = (await list()).body as unknown as Page;

    expect(idsOf(page)).toEqual([good]);
  });

  it('keeps a very long stream: the link check applies the length limit', async () => {
    const [id = ''] = streams(1);
    change(id, { duration: 'PT11H59M' });

    const page = (await list()).body as unknown as Page;

    expect(page.items[0]?.['durationSeconds']).toBe(43_140);
  });

  it('answers a channel with no finished stream with no items, without asking for videos', async () => {
    const answer = await list();

    expect(answer.body).toEqual({ items: [], nextCursor: null });
    expect(world.google.calls('videos')).toHaveLength(0);
  });

  it('names the caller own channel only', async () => {
    streams(2);

    const own = await list(`?accountId=${ACCOUNT}`);
    const foreign = await list(`?accountId=${ACCOUNT}`, BOB);

    expect(own.status).toBe(200);
    expect(foreign.status).toBe(404);
    expect(foreign.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(world.google.calls('livebroadcasts')).toHaveLength(1);
  });

  it('refuses a token whose channel is not the stored one', async () => {
    streams(1);
    world.google.grant(`refresh-of-${ACCOUNT}`, 'UC-another-channel');

    const answer = await list();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
    expect(world.google.calls('livebroadcasts')).toHaveLength(0);
  });
});

describe('when live streams cannot be read', () => {
  it('says live streaming is not enabled with an empty list, not an error', async () => {
    streams(1);
    world.google.fault('livebroadcasts', { status: 403, reason: 'liveStreamingNotEnabled' });

    const answer = await list();

    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ items: [], nextCursor: null, liveStreamingNotEnabled: true });
  });

  it('leaves the video list working when live streaming is not enabled', async () => {
    const ids = streams(1);
    world.google.uploads.set(CHANNEL, ids);
    world.google.fault('livebroadcasts', { status: 403, reason: 'liveStreamingNotEnabled' });
    await list();

    const videos = await world.call('GET', '/highlights/youtube/videos', { user: ALICE });

    expect(videos.status).toBe(200);
    expect((videos.body as unknown as Page).items).toHaveLength(1);
  });

  it.each(['channels', 'livebroadcasts', 'videos'] as const)(
    'says YouTube failed when %s answers an error',
    async (route) => {
      streams(2);
      world.google.fault(route, { status: 500 });

      const answer = await list();

      expect(answer.status).toBe(422);
      expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_FAILED');
    },
  );

  it('asks the user to connect again when the token is refused', async () => {
    streams(1);
    world.google.fault('livebroadcasts', { status: 401, reason: 'authError' });

    const answer = await list();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });
});

describe('the request itself', () => {
  it.each(['?cursor=has space', `?cursor=${'a'.repeat(300)}`, '?accountId=../x', '?mine=true'])(
    'refuses the query %s',
    async (query) => {
      const answer = await list(query);

      expect(answer.status).toBe(400);
      expect(world.google.seen).toHaveLength(0);
    },
  );

  it('is closed to a caller without the Highlight permission or plan access', async () => {
    world.permissions.set(ALICE, []);

    const answer = await list();

    expect(answer.status).toBe(403);
    expect(world.google.seen).toHaveLength(0);
  });

  it('never logs a video id, a title or a token, and stores nothing', async () => {
    const [id = ''] = streams(1);
    world.google.fault('videos', { status: 500 });
    await list();
    await list();

    const text = logged.join('\n');
    expect(text).not.toContain(id);
    expect(text).not.toContain('Stream 1');
    expect(text).not.toContain('access-');
    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });
});
