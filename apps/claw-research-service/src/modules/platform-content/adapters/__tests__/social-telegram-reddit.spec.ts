import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { blocked } from '../../utilities/blocked.utility';
import { readSocial } from './social-test-helpers';

const TG_URL = 'https://t.me/durov/563';

const TELEGRAM_HTML = `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="durov/562">
<div class="tgme_widget_message_text js-message_text">Another post</div></div></div>
<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="durov/563">
<div class="tgme_widget_message_author"><a class="tgme_widget_message_owner_name" href="https://t.me/durov"><span dir="auto">Pavel Durov</span></a></div>
<a class="tgme_widget_message_photo_wrap" href="x" style="width:100px;background-image:url('https://cdn4.telesco.pe/file/a.jpg')"></a>
<div class="tgme_widget_message_text js-message_text" dir="auto">Patent trolls are running rampant. <br/><br/>Fight &amp; win &#33;</div>
<div class="tgme_widget_message_info"><span class="tgme_widget_message_views">1.2M</span>
<a class="tgme_widget_message_date" href="x"><time datetime="2026-12-06T10:15:32+00:00" class="time">10:15</time></a></div></div></div>`;

describe('Telegram adapter', () => {
  it('reads the matching message only: text, author, date, photo, views', async () => {
    const seen: string[] = [];
    const result = await readSocial(TG_URL, () => TELEGRAM_HTML, seen);
    expect(result).toMatchObject({
      platform: 'Telegram',
      author: 'Pavel Durov',
      publishedAt: '2026-12-06T10:15:32.000Z',
      thumbnailUrl: 'https://cdn4.telesco.pe/file/a.jpg',
      comments: [],
    });
    const caption = (result as { caption: string }).caption;
    expect(caption).toContain('Patent trolls are running rampant.\nFight & win !');
    expect(caption).not.toContain('Another post');
    expect(caption).toContain('1.2M views');
    expect((result as { warnings: string[] }).warnings[0]).toContain('no alt text');
    expect(seen).toEqual(['https://t.me/durov/563?embed=1&mode=tme']);
  });

  it('a page with no message is not-found', async () => {
    expect(
      await readSocial(TG_URL, () => '<html><body>Preview unavailable</body></html>'),
    ).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });
});

const REDDIT_URL = 'https://old.reddit.com/r/programming/comments/abc123/some_title/';

function redditBody(commentCount: number): string {
  const comments = Array.from({ length: commentCount }, (_, index) => ({
    kind: 't1',
    data: { author: `person${index}`, body: `comment ${index}`, created_utc: 1796560000 + index },
  }));
  return JSON.stringify([
    {
      data: {
        children: [
          {
            kind: 't3',
            data: {
              title: 'A post title',
              selftext: 'Body of the post',
              author: 'op',
              created_utc: 1796550000,
              score: 42,
              num_comments: commentCount,
              thumbnail: 'https://b.thumbs.redditmedia.com/t.jpg',
            },
          },
        ],
      },
    },
    {
      data: {
        children: [
          { kind: 't1', data: { author: 'gone', body: '[deleted]' } },
          ...comments,
          { kind: 'more', data: { count: 10 } },
        ],
      },
    },
  ]);
}

describe('Reddit adapter', () => {
  it('reads the post and the top comments from the .json on the one fetch host', async () => {
    const seen: string[] = [];
    const result = await readSocial(REDDIT_URL, () => redditBody(3), seen);
    expect(result).toMatchObject({
      platform: 'Reddit',
      title: 'A post title',
      author: 'u/op',
      thumbnailUrl: 'https://b.thumbs.redditmedia.com/t.jpg',
    });
    expect((result as { caption: string }).caption).toContain('Body of the post');
    expect((result as { comments: { author: string }[] }).comments.map((c) => c.author)).toEqual([
      'u/person0',
      'u/person1',
      'u/person2',
    ]);
    expect(seen[0]).toBe(
      'https://www.reddit.com/r/programming/comments/abc123.json?limit=20&sort=top&raw_json=1',
    );
  });

  it('caps comments at 20', async () => {
    const result = await readSocial(REDDIT_URL, () => redditBody(30));
    expect((result as { comments: unknown[] }).comments).toHaveLength(20);
  });

  it('a 403 from the platform is a forbidden outcome the service can fall back from', async () => {
    const refusal = blocked(
      PlatformContentBlockedReason.FORBIDDEN,
      'Reddit refused the public request.',
    );
    expect(await readSocial(REDDIT_URL, () => refusal)).toBe(refusal);
  });

  it('a 429 stays rate-limited', async () => {
    const refusal = blocked(PlatformContentBlockedReason.RATE_LIMITED, 'slow');
    expect(await readSocial(REDDIT_URL, () => refusal)).toBe(refusal);
  });

  it('a block page served with 200 is forbidden, not content', async () => {
    expect(
      await readSocial(REDDIT_URL, () => '<html><body>whoa there, pardner</body></html>'),
    ).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.FORBIDDEN,
    });
  });

  it('a JSON error body is forbidden', async () => {
    expect(await readSocial(REDDIT_URL, () => '{"message":"Forbidden","error":403}')).toMatchObject(
      {
        blocked: true,
        reason: PlatformContentBlockedReason.FORBIDDEN,
      },
    );
  });

  it('a short redd.it link reads the id-only comments path', async () => {
    const seen: string[] = [];
    await readSocial('https://redd.it/abc123', () => redditBody(1), seen);
    expect(seen[0]).toContain('https://www.reddit.com/comments/abc123.json');
  });
});
