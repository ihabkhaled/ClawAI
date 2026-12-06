import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import { blocked } from '../../utilities/blocked.utility';
import { readSocial } from './social-test-helpers';

const BSKY_URL = 'https://bsky.app/profile/bsky.app/post/3n3ufqhdgyc25';

function bskyReply(index: number): unknown {
  return {
    $type: 'app.bsky.feed.defs#threadViewPost',
    post: {
      author: { handle: `user${index}.bsky.social`, displayName: `User ${index}` },
      record: { text: `reply ${index}`, createdAt: '2026-12-06T10:00:00.000Z' },
    },
  };
}

function bskyThread(replyCount: number): string {
  return JSON.stringify({
    thread: {
      $type: 'app.bsky.feed.defs#threadViewPost',
      post: {
        author: { handle: 'bsky.app', displayName: 'Bluesky' },
        record: { text: 'Hello from the app', createdAt: '2026-12-05T08:30:00.000Z' },
        likeCount: 12,
        repostCount: 3,
        replyCount,
        embed: {
          $type: 'app.bsky.embed.images#view',
          images: [
            { alt: 'A blue butterfly logo', thumb: 'https://cdn.bsky.app/img/a.jpg' },
            { alt: '', thumb: 'https://cdn.bsky.app/img/b.jpg' },
          ],
        },
      },
      replies: Array.from({ length: replyCount }, (_, index) => bskyReply(index)),
    },
  });
}

describe('Bluesky adapter', () => {
  it('reads the post, author, date, image alt text and fetches only the public API host', async () => {
    const seen: string[] = [];
    const result = await readSocial(BSKY_URL, () => bskyThread(2), seen);
    expect(result).toMatchObject({
      platform: 'Bluesky',
      kind: 'post',
      author: 'Bluesky (@bsky.app)',
      publishedAt: '2026-12-05T08:30:00.000Z',
      thumbnailUrl: 'https://cdn.bsky.app/img/a.jpg',
      imageNotes: ['A blue butterfly logo'],
      provenance: PlatformContentProvenance.LIVE,
      warnings: ['some images have no alt text'],
    });
    expect(result).toMatchObject({ caption: expect.stringContaining('Hello from the app') });
    expect((result as { comments: unknown[] }).comments).toHaveLength(2);
    expect(new URL(seen[0] ?? '').hostname).toBe('public.api.bsky.app');
    expect(decodeURIComponent(seen[0] ?? '')).toContain(
      'at://bsky.app/app.bsky.feed.post/3n3ufqhdgyc25',
    );
  });

  it('caps replies at 20', async () => {
    const result = await readSocial(BSKY_URL, () => bskyThread(35));
    expect((result as { comments: unknown[] }).comments).toHaveLength(20);
  });

  it('a blocked or deleted post is not-found, never invented content', async () => {
    const body = JSON.stringify({
      thread: { $type: 'app.bsky.feed.defs#notFoundPost', notFound: true },
    });
    expect(await readSocial(BSKY_URL, () => body)).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });

  it('passes a platform refusal through', async () => {
    const refusal = blocked(PlatformContentBlockedReason.RATE_LIMITED, 'slow down');
    expect(await readSocial(BSKY_URL, () => refusal)).toBe(refusal);
  });
});

const MASTO_URL = 'https://mastodon.social/@Gargron/117737009451592183';

function mastoStatus(): string {
  return JSON.stringify({
    id: '117737009451592183',
    created_at: '2026-12-06T02:29:52.180Z',
    spoiler_text: '',
    content: '<p>To conserve &amp; save energy?</p><p>Second line &#064;you</p>',
    account: { display_name: 'Eugen Rochko', acct: 'Gargron' },
    favourites_count: 5,
    reblogs_count: 1,
    replies_count: 1,
    media_attachments: [
      {
        description: 'A white man with glasses',
        preview_url: 'https://files.mastodon.social/p.png',
      },
    ],
  });
}

function mastoContext(count: number): string {
  return JSON.stringify({
    ancestors: [],
    descendants: Array.from({ length: count }, (_, index) => ({
      content: `<p>reply ${index}</p>`,
      created_at: '2026-12-06T03:00:00.000Z',
      account: { display_name: '', acct: `u${index}@other.example` },
    })),
  });
}

describe('Mastodon adapter', () => {
  const respond =
    (replies: number) =>
    (url: string): string =>
      url.endsWith('/context') ? mastoContext(replies) : mastoStatus();

  it('reads text without markup, decodes entities once, takes alt text and replies', async () => {
    const seen: string[] = [];
    const result = await readSocial(MASTO_URL, respond(3), seen);
    expect(result).toMatchObject({
      platform: 'Mastodon',
      author: 'Eugen Rochko (@Gargron)',
      publishedAt: '2026-12-06T02:29:52.180Z',
      imageNotes: ['A white man with glasses'],
      thumbnailUrl: 'https://files.mastodon.social/p.png',
      warnings: [],
    });
    const caption = (result as { caption: string }).caption;
    expect(caption).toContain('To conserve & save energy?\nSecond line @you');
    expect(caption).toContain('5 favourites');
    expect((result as { comments: { author: string }[] }).comments[1]?.author).toBe(
      '@u1@other.example',
    );
    expect(seen).toEqual([
      'https://mastodon.social/api/v1/statuses/117737009451592183',
      'https://mastodon.social/api/v1/statuses/117737009451592183/context',
    ]);
  });

  it('caps replies at 20', async () => {
    const result = await readSocial(MASTO_URL, respond(50));
    expect((result as { comments: unknown[] }).comments).toHaveLength(20);
  });

  it('keeps the post and warns when the context call is refused', async () => {
    const result = await readSocial(MASTO_URL, (url) =>
      url.endsWith('/context')
        ? blocked(PlatformContentBlockedReason.FORBIDDEN, 'no')
        : mastoStatus(),
    );
    expect(result).toMatchObject({
      comments: [],
      warnings: ['replies could not be read from this server'],
    });
  });

  it('an empty answer is not-found', async () => {
    expect(await readSocial(MASTO_URL, () => '{}')).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });
});
