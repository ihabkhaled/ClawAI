import { describe, expect, it } from 'vitest';

import { isPlatformApiHost } from '../../../platforms/utilities/platform-http.utility';
import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import { blocked } from '../../utilities/blocked.utility';
import { LEMMY_HOSTS } from '../social-lemmy.constants';
import { LEMMY_COMMENTS_LIVE, LEMMY_POST_LIVE } from './lemmy-live.fixture';
import { matchSocial, readSocial } from './social-test-helpers';

const URL_OK = 'https://lemmy.world/post/4133901';
const HOSTILE = '<script>alert(1)</script><img src=x onerror=alert(2)>';

function answer(
  url: string,
  post: string = LEMMY_POST_LIVE,
  comments: string = LEMMY_COMMENTS_LIVE,
): string {
  return url.includes('/api/v3/comment/list') ? comments : post;
}

describe('Lemmy adapter: match', () => {
  it('matches a post on a named instance and builds the canonical link from validated parts', () => {
    expect(matchSocial(URL_OK)?.match).toMatchObject({
      platform: 'Lemmy',
      canonicalUrl: URL_OK,
      params: { host: 'lemmy.world', id: '4133901' },
    });
    expect(matchSocial('https://sh.itjust.works/post/42?x=1#c')?.match.canonicalUrl).toBe(
      'https://sh.itjust.works/post/42',
    );
  });

  it.each([
    'https://evil.com/post/4133901',
    'https://lemmy.world.evil.com/post/1',
    'https://evillemmy.world/post/1',
    'https://a.b.lemmy.world/post/1',
    'https://www.lemmy.world/post/1',
    'https://user:pw@lemmy.world/post/1',
    'http://lemmy.world/post/1',
    'https://lemmy.world:8443/post/1',
    'https://lemmy.world/post/',
    'https://lemmy.world/post/abc',
    'https://lemmy.world/post/1/extra',
    'https://lemmy.world/post/../../etc',
    'https://lemmy.world/post/1%2F..%2Fx',
    'https://lemmy.world/c/world',
    'https://lemmy.world/comment/12',
    'https://lemmy.world/post/1234567890123',
    'https://lemmy.world/',
  ])('does not match %s', (raw) => {
    expect(matchSocial(raw)?.adapter.id).not.toBe('social-lemmy');
  });

  it('every named instance is on the platform host allow-list', () => {
    for (const host of LEMMY_HOSTS) {
      expect(isPlatformApiHost(host), host).toBe(true);
    }
  });
});

describe('Lemmy adapter: read (recorded 2026-12-17 from lemmy.world, no sign-in)', () => {
  it('reads the live post and its top comments through the instance API only', async () => {
    const seen: string[] = [];
    const result = await readSocial(URL_OK, (url) => answer(url), seen);
    expect(result).toMatchObject({
      platform: 'Lemmy',
      kind: 'post',
      provenance: PlatformContentProvenance.LIVE,
      author: 'sv1sjp',
    });
    const record = result as { title: string; caption: string; comments: { text: string }[] };
    expect(record.title).toContain('climate activist');
    expect(record.caption).toContain('[Community: c/world]');
    expect(record.caption).toContain('[Link: https://www.theguardian.com/');
    expect(record.caption).toContain('2298 points');
    expect(record.comments.length).toBeGreaterThan(0);
    expect(seen).toEqual([
      'https://lemmy.world/api/v3/post?id=4133901',
      'https://lemmy.world/api/v3/comment/list?post_id=4133901&sort=Top&max_depth=1&limit=20',
    ]);
  });

  it('a post that is removed, deleted or missing is not-found, not an empty record', async () => {
    for (const post of [
      JSON.stringify({ post_view: { post: { id: 1, name: 'x', removed: true } } }),
      JSON.stringify({ post_view: { post: { id: 1, name: 'x', deleted: true } } }),
      JSON.stringify({ post_view: { post: { id: 1 } } }),
      JSON.stringify({ error: 'couldnt_find_post' }),
      'not json',
    ]) {
      expect(await readSocial(URL_OK, (url) => answer(url, post))).toMatchObject({
        blocked: true,
        reason: PlatformContentBlockedReason.NOT_FOUND,
      });
    }
  });

  it('a refused post fetch is returned as it is; refused comments only add a warning', async () => {
    const refused = blocked(PlatformContentBlockedReason.RATE_LIMITED, 'Lemmy is busy.');
    expect(await readSocial(URL_OK, () => refused)).toBe(refused);
    const result = await readSocial(URL_OK, (url) =>
      url.includes('/comment/list') ? refused : LEMMY_POST_LIVE,
    );
    expect((result as { comments: unknown[]; warnings: string[] }).comments).toEqual([]);
    expect((result as { warnings: string[] }).warnings).toContain(
      'comments could not be read from this server',
    );
  });

  it('hostile text: markup stripped, removed comments dropped, at most 20 comments, adult content flagged', async () => {
    const post = JSON.stringify({
      post_view: {
        post: {
          id: 5,
          name: `Title ${HOSTILE}`,
          body: `Body ${HOSTILE}`,
          nsfw: true,
          url: 'https://x.example/a',
        },
        creator: { name: `bob${HOSTILE}` },
        community: { name: 'c' },
        counts: { score: 1, comments: 99 },
      },
    });
    const comments = JSON.stringify({
      comments: [
        { comment: { id: 1, content: 'removed one', removed: true } },
        { comment: { id: 2, content: 'deleted one', deleted: true } },
        ...Array.from({ length: 30 }, (_, index) => ({
          comment: { id: 10 + index, content: `c ${String(index)} ${HOSTILE}` },
          creator: { name: 'p' },
        })),
        null,
        'x',
      ],
    });
    const result = (await readSocial(URL_OK, (url) => answer(url, post, comments))) as {
      title: string;
      comments: { text: string }[];
      warnings: string[];
    };
    expect(result.comments).toHaveLength(20);
    expect(result.comments.every((comment) => !comment.text.includes('removed one'))).toBe(true);
    expect(result.warnings).toContain('the post is marked as adult content');
    expect(JSON.stringify(result)).not.toMatch(/<script|<img|onerror/u);
  });

  it('a 400 KB body with unclosed tags is bounded work', async () => {
    const post = JSON.stringify({
      post_view: { post: { id: 6, name: 'T', body: `<p ${'<'.repeat(400_000)}` } },
    });
    const started = Date.now();
    await readSocial(URL_OK, (url) => answer(url, post));
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
