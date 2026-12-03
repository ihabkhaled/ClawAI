import { Logger } from '@nestjs/common';

import { ALICE, BOB, YoutubeHarness } from './support/youtube-harness';

// ADR-260: `GET /highlights/youtube/videos` lists the connected channel's OWN uploads for the wizard's
// picker, through the official Data API with the channel's own token (fake Google here). Nothing is
// stored, and a video the API does not return for the user's channel is never offered.

const ACCOUNT = `acc-${ALICE}`;
const CHANNEL = `UC-${ALICE}`;
const URL_PATH = '/highlights/youtube/videos';
const videoId = (index: number): string => `v${String(index).padStart(10, '0')}`;

let world: YoutubeHarness;
const logged: string[] = [];

type Page = { items: Array<Record<string, unknown>>; nextCursor: string | null };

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

/** `count` uploads of the channel, newest first, each with a title and a length. */
function upload(count: number, channelId = CHANNEL): string[] {
  const ids = Array.from({ length: count }, (_unused, index) => videoId(index + 1));
  for (const [index, id] of ids.entries()) {
    world.google.videos.set(id, {
      uploadStatus: 'processed',
      privacyStatus: 'private',
      channelId,
      title: `Title ${String(index + 1)}`,
      duration: `PT${String(index + 1)}M5S`,
    });
  }
  world.google.uploads.set(channelId, ids);
  return ids;
}

function list(query = '', user: string = ALICE) {
  return world.call('GET', `${URL_PATH}${query}`, { user });
}

describe('listing the own uploads of the connected channel', () => {
  it('answers a first page with title and length, and a cursor for the next', async () => {
    const ids = upload(30);

    const answer = await list();

    expect(answer.status).toBe(200);
    const page = answer.body as unknown as Page;
    expect(page.items).toHaveLength(25);
    expect(page.items[0]).toEqual({ videoId: ids[0], title: 'Title 1', durationSeconds: 65 });
    expect(page.nextCursor).toEqual(expect.any(String));
  });

  it('pages on with the cursor, and the last page has none', async () => {
    const ids = upload(30);
    const first = (await list()).body as unknown as Page;

    const second = (await list(`?cursor=${String(first.nextCursor)}`)).body as unknown as Page;

    expect(second.items.map((item) => item['videoId'])).toEqual(ids.slice(25));
    expect(second.nextCursor).toBeNull();
  });

  it('costs about three quota units a page: channels, playlistItems, videos, all with the own token', async () => {
    upload(3);

    await list();

    for (const route of ['channels', 'playlistitems', 'videos'] as const) {
      expect(world.google.calls(route)).toHaveLength(1);
      expect(world.google.calls(route)[0]?.authorization).toMatch(/^Bearer access-/u);
    }
  });

  it('reads the playlist of the OWN channel only, whatever the cursor says', async () => {
    upload(3);
    upload(3, 'UC-someone-else');

    await list('?cursor=p0');

    const seen = world.google.calls('playlistitems')[0]?.search ?? '';
    expect(new URLSearchParams(seen).get('playlistId')).toBe(`UU${CHANNEL}`);
  });

  it('offers only videos the API returns for the channel: a deleted video is left out', async () => {
    const ids = upload(3);
    world.google.videos.delete(ids[1] ?? '');

    const page = (await list()).body as unknown as Page;

    expect(page.items.map((item) => item['videoId'])).toEqual([ids[0], ids[2]]);
  });

  it('leaves out a video that belongs to another channel even if the playlist names it', async () => {
    const ids = upload(2);
    world.google.videos.set(ids[0] ?? '', {
      uploadStatus: 'processed',
      privacyStatus: 'public',
      channelId: 'UC-someone-else',
      title: 'Not mine',
      duration: 'PT1M',
    });

    const page = (await list()).body as unknown as Page;

    expect(page.items.map((item) => item['videoId'])).toEqual([ids[1]]);
  });

  it('gives no length for a live stream', async () => {
    const [id = ''] = upload(1);
    world.google.videos.set(id, {
      uploadStatus: 'processed',
      privacyStatus: 'public',
      channelId: CHANNEL,
      title: 'Live',
      duration: 'P0D',
    });

    const page = (await list()).body as unknown as Page;

    expect(page.items[0]).toEqual({ videoId: id, title: 'Live', durationSeconds: null });
  });

  it('answers an empty channel with no items and no cursor', async () => {
    const answer = await list();

    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ items: [], nextCursor: null });
  });

  it('names a channel with `accountId` and refuses one that is not the caller own', async () => {
    upload(2);

    const own = await list(`?accountId=${ACCOUNT}`);
    const foreign = await list(`?accountId=${ACCOUNT}`, BOB);

    expect(own.status).toBe(200);
    expect(foreign.status).toBe(404);
    expect(foreign.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(world.google.calls('channels')).toHaveLength(1);
  });

  it('refuses a caller with no connected channel and never asks Google', async () => {
    const answer = await list('', BOB);

    expect(answer.status).toBe(404);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(world.google.seen).toHaveLength(0);
  });

  it('refuses a channel that was disconnected', async () => {
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REVOKED';

    const answer = await list(`?accountId=${ACCOUNT}`);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
  });

  it('refuses a token whose channel is not the stored one and asks to connect again', async () => {
    upload(1);
    world.google.grant(`refresh-of-${ACCOUNT}`, 'UC-another-channel');

    const answer = await list();

    expect(answer.status).toBe(409);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });
});

describe('when Google or the grant cannot answer', () => {
  it('asks the user to connect again when the token is refused', async () => {
    upload(1);
    world.google.fault('channels', { status: 401, reason: 'authError' });

    const answer = await list();

    expect(answer.status).toBe(409);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });

  it('asks the user to connect again when the grant was revoked at Google', async () => {
    upload(1);
    world.google.refreshTokens.clear();

    const answer = await list();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });

  it('asks the user to connect again when the channel needs it', async () => {
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REAUTH_REQUIRED';

    const answer = await list();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
  });

  it.each(['channels', 'playlistitems', 'videos'] as const)(
    'says YouTube failed when %s answers an error',
    async (route) => {
      upload(2);
      world.google.fault(route, { status: 500 });

      const answer = await list();

      expect(answer.status).toBe(422);
      expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_FAILED');
    },
  );

  it('says YouTube failed for an answer that cannot be read', async () => {
    upload(2);
    world.google.fault('playlistitems', { status: 200, body: '<html>nope</html>' });

    const answer = await list();

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_FAILED');
  });
});

describe('the request itself', () => {
  it.each(['?cursor=', '?cursor=has space', `?cursor=${'a'.repeat(300)}`, '?accountId=../x'])(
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
    expect(answer.body['errorCode']).toBe('FEATURE_NOT_PERMITTED');
    expect(world.google.seen).toHaveLength(0);
  });

  it('never logs a video id, a title or a token', async () => {
    const [id = ''] = upload(1);
    world.google.fault('videos', { status: 500 });
    await list();
    world.google.uploads.set(CHANNEL, [id]);
    await list();

    const text = logged.join('\n');
    expect(text).not.toContain(id);
    expect(text).not.toContain('Title 1');
    expect(text).not.toContain('access-');
  });

  it('stores nothing from YouTube', async () => {
    upload(3);
    // The token refresh touches `updatedAt`; nothing else of the channel row may change.
    const snapshot = (): string =>
      JSON.stringify(world.db.highlightYoutubeAccount.rows.map(({ updatedAt, ...rest }) => rest));
    const before = snapshot();

    await list();

    expect(snapshot()).toBe(before);
    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });
});
