import { describe, expect, it } from 'vitest';

import { SOCIAL_API_ADAPTERS } from '../social-api.adapters';
import { adapterIdFor, readSocial } from './social-test-helpers';

const POSITIVE: ReadonlyArray<readonly [string, string]> = [
  ['https://bsky.app/profile/bsky.app/post/3n3ufqhdgyc25', 'social-bluesky'],
  [
    'https://bsky.app/profile/did:plc:z72i7hdynmk6r22z27h6tvur/post/3n3ufqhdgyc25',
    'social-bluesky',
  ],
  ['https://mastodon.social/@Gargron/117737009451592183', 'social-mastodon'],
  ['https://fosstodon.org/users/someone/statuses/1234567', 'social-mastodon'],
  ['https://infosec.exchange/@user@other.example/1234567', 'social-mastodon'],
  ['https://t.me/durov/563', 'social-telegram'],
  ['https://t.me/s/durov/563', 'social-telegram'],
  ['https://www.reddit.com/r/programming/comments/abc123/some_title/', 'social-reddit'],
  ['https://old.reddit.com/r/programming/comments/abc123/', 'social-reddit'],
  ['https://redd.it/abc123', 'social-reddit'],
  ['https://www.threads.net/@zuck/post/C1abcDEF2gh', 'social-threads'],
  ['https://www.threads.com/@zuck', 'social-threads'],
  ['https://www.instagram.com/p/CuE2WNQs6vH/', 'social-instagram'],
  ['https://www.instagram.com/someone/reel/CuE2WNQs6vH/', 'social-instagram'],
  ['https://www.facebook.com/facebook/posts/10158', 'social-facebook'],
  ['https://fb.watch/abcDEF123/', 'social-facebook'],
  ['https://www.linkedin.com/posts/someone_topic-activity-123-abcd', 'social-linkedin'],
  ['https://www.linkedin.com/company/microsoft', 'social-linkedin'],
  ['https://www.twitch.tv/twitch', 'social-twitch'],
  ['https://clips.twitch.tv/FunnyClipSlug-abc123', 'social-twitch'],
  ['https://www.twitch.tv/videos/123456789', 'social-twitch'],
  ['https://kick.com/xqc', 'social-kick'],
  ['https://www.bilibili.com/video/BV1xx411c7mD/', 'social-bilibili'],
];

const NEGATIVE: readonly string[] = [
  'https://bsky.app.evil.com/profile/bsky.app/post/3n3ufqhdgyc25',
  'https://evilbsky.app/profile/bsky.app/post/3n3ufqhdgyc25',
  'https://bsky.app/profile/bsky.app',
  'https://mastodon.social.evil.com/@Gargron/117737009451592183',
  'https://notmastodon.social/@Gargron/117737009451592183',
  'https://random.example/@Gargron/117737009451592183',
  'https://mastodon.social/@Gargron',
  'https://t.me.evil.com/durov/563',
  'https://t.me/durov',
  'https://t.me/c/12345/6',
  'https://reddit.com.evil.com/r/a/comments/abc123/',
  'https://www.reddit.com/r/programming/',
  'https://redd.it.evil.com/abc123',
  'https://threads.net.evil.com/@zuck',
  'https://www.instagram.com/someone/',
  'https://instagram.com.evil.com/p/CuE2WNQs6vH/',
  'https://facebook.com.evil.com/facebook',
  'https://www.facebook.com/login',
  'https://www.linkedin.com/in/someone',
  'https://linkedin.com.evil.com/company/microsoft',
  'https://www.twitch.tv/directory',
  'https://twitch.tv.evil.com/twitch',
  'https://kick.com/categories',
  'https://kick.com.evil.com/xqc',
  'https://www.bilibili.com/video/av170001',
  'https://bilibili.com.evil.com/video/BV1xx411c7mD',
  'https://example.com/',
];

const READ_SAMPLES: readonly string[] = POSITIVE.map(([url]) => url);

describe('social adapters: match', () => {
  it.each(POSITIVE)('%s -> %s', (url, id) => {
    expect(adapterIdFor(url)).toBe(id);
  });

  it.each(NEGATIVE)('does not match %s', (url) => {
    expect(adapterIdFor(url)).toBeNull();
  });

  it('every adapter id is unique and kebab-case', () => {
    const ids = SOCIAL_API_ADAPTERS.map((adapter) => adapter.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z0-9-]+$/u.test(id))).toBe(true);
  });

  it.each(READ_SAMPLES)('%s only ever fetches a host the adapter lists', async (url) => {
    const seen: string[] = [];
    const result = await readSocial(url, () => '{}', seen);
    expect(seen.length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain('allowed host list');
  });
});
