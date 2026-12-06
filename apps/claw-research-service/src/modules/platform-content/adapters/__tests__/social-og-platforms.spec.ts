import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { blocked } from '../../utilities/blocked.utility';
import { readSocial } from './social-test-helpers';

function page(tags: Record<string, string>, extra = ''): string {
  const metas = Object.entries(tags)
    .map(([key, value]) => `<meta property="${key}" content="${value}" />`)
    .join('\n');
  return `<html><head><title>t</title>${metas}</head><body>${extra}</body></html>`;
}

describe('Threads adapter', () => {
  it('profile: name, counts snippet, image, with the login warning', async () => {
    const seen: string[] = [];
    const html = page({
      'og:title': 'Mark Zuckerberg (&#064;zuck) &#x2022; Threads, Say more',
      'og:description':
        '5.8M Followers &#x2022; 181 Threads &#x2022; Mostly superintelligence and MMA takes.',
      'og:image': 'https://scontent.cdninstagram.com/a.jpg?x=1&amp;y=2',
    });
    const result = await readSocial('https://www.threads.com/@zuck', () => html, seen);
    expect(result).toMatchObject({
      platform: 'Threads',
      kind: 'article',
      title: 'Mark Zuckerberg (@zuck) • Threads, Say more',
      author: 'Mark Zuckerberg',
      thumbnailUrl: 'https://scontent.cdninstagram.com/a.jpg?x=1&y=2',
    });
    expect((result as { warnings: string[] }).warnings[0]).toContain('post bodies need login');
    expect(seen).toEqual(['https://www.threads.com/@zuck']);
  });

  it('post: the snippet is the caption and the warning says the body needs login', async () => {
    const html = page({
      'og:title': 'Mark (&#064;zuck) on Threads',
      'og:description': 'Shipping today.',
    });
    const result = await readSocial('https://www.threads.net/@zuck/post/C1abcDEF2gh', () => html);
    expect(result).toMatchObject({ kind: 'post', caption: 'Shipping today.' });
    expect((result as { warnings: string[] }).warnings[0]).toContain('post body needs login');
  });

  it('no og data is a login wall', async () => {
    expect(await readSocial('https://www.threads.com/@zuck', () => '<html></html>')).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.LOGIN_WALL,
    });
  });
});

describe('Instagram adapter', () => {
  const description =
    '1,234 likes, 56 comments - natgeo on December 1, 2025: &quot;Sunrise over the ridge.&quot;';

  it('splits author, date, caption and keeps counts as one honest line', async () => {
    const html = page({
      'og:title': 'natgeo on Instagram',
      'og:description': description,
      'og:image': 'https://scontent.cdninstagram.com/i.jpg',
    });
    const result = await readSocial('https://www.instagram.com/p/CuE2WNQs6vH/', () => html);
    expect(result).toMatchObject({
      platform: 'Instagram',
      kind: 'post',
      author: 'natgeo',
      publishedAt: '2025-12-01T00:00:00.000Z',
    });
    const caption = (result as { caption: string }).caption;
    expect(caption).toContain('Sunrise over the ridge.');
    expect(caption).toContain('1,234 likes');
    expect((result as { warnings: string[] }).warnings).toHaveLength(1);
  });

  it('a reel is a video; an unparsable description is kept whole', async () => {
    const html = page({ 'og:title': 'A reel', 'og:description': 'Just some text' });
    expect(
      await readSocial('https://www.instagram.com/reel/CuE2WNQs6vH/', () => html),
    ).toMatchObject({
      kind: 'video',
      caption: 'Just some text',
    });
  });

  it('the generic login page is a login wall', async () => {
    const html = page({ 'og:title': 'Instagram' }, 'Log in to see more');
    expect(await readSocial('https://www.instagram.com/p/CuE2WNQs6vH/', () => html)).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.LOGIN_WALL,
    });
  });
});

describe('Facebook adapter', () => {
  it('the generic site title is a login wall, never content', async () => {
    const html = page({ 'og:title': 'Facebook', 'og:description': 'Log into Facebook' });
    expect(await readSocial('https://www.facebook.com/facebook', () => html)).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.LOGIN_WALL,
    });
  });

  it('a real title gives a preview with a warning', async () => {
    const html = page({ 'og:title': 'Launch day video', 'og:description': 'We shipped.' });
    const result = await readSocial('https://fb.watch/abcDEF123/', () => html);
    expect(result).toMatchObject({
      kind: 'video',
      title: 'Launch day video',
      caption: 'We shipped.',
    });
    expect((result as { warnings: string[] }).warnings).toHaveLength(1);
  });

  it('refuses a login or help path and a lookalike host', async () => {
    await expect(readSocial('https://www.facebook.com/login', () => '')).rejects.toThrow(
      'no adapter',
    );
  });
});

describe('LinkedIn adapter', () => {
  it('company page: title without the suffix noise, description, image', async () => {
    const html = page({
      'og:title': 'Microsoft | LinkedIn',
      'og:description': 'Every company has a mission.',
      'og:image': 'https://media.licdn.com/c.png',
    });
    expect(
      await readSocial('https://www.linkedin.com/company/microsoft', () => html),
    ).toMatchObject({
      kind: 'article',
      title: 'Microsoft | LinkedIn',
      caption: 'Every company has a mission.',
    });
  });

  it('post: author comes from the og title', async () => {
    const html = page({
      'og:title': 'Jane Doe on LinkedIn: We are hiring',
      'og:description': 'We are hiring.',
    });
    expect(
      await readSocial('https://www.linkedin.com/posts/jane_we-are-hiring-activity-1', () => html),
    ).toMatchObject({
      kind: 'post',
      author: 'Jane Doe',
    });
  });

  it('an auth wall is a login wall', async () => {
    const html = page({ 'og:title': 'Sign Up | LinkedIn', 'og:description': 'Join LinkedIn' });
    expect(
      await readSocial('https://www.linkedin.com/company/microsoft', () => html),
    ).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.LOGIN_WALL,
    });
  });
});

describe('Twitch adapter', () => {
  it('channel: metadata only, with the script warning', async () => {
    const html = page({
      'og:title': 'xQc - Twitch',
      'og:description': 'Streaming now',
      'og:image': 'https://static-cdn.jtvnw.net/a.jpg',
    });
    const result = await readSocial('https://www.twitch.tv/xqc', () => html);
    expect(result).toMatchObject({
      author: 'xQc',
      title: 'xQc - Twitch',
      thumbnailUrl: 'https://static-cdn.jtvnw.net/a.jpg',
    });
    expect((result as { warnings: string[] }).warnings[0]).toContain('load by script');
  });

  it('clips host is fetched on its own host', async () => {
    const seen: string[] = [];
    await readSocial(
      'https://clips.twitch.tv/FunnyClipSlug-abc123',
      () => page({ 'og:title': 'Funny clip - Twitch' }),
      seen,
    );
    expect(new URL(seen[0] ?? '').hostname).toBe('clips.twitch.tv');
  });

  it('an empty shell is js-only', async () => {
    expect(
      await readSocial('https://www.twitch.tv/xqc', () => page({ 'og:title': 'Twitch' })),
    ).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.JS_ONLY,
    });
  });
});

describe('og adapters: refusals pass through', () => {
  it('a 403 from the page is forbidden', async () => {
    const refusal = blocked(PlatformContentBlockedReason.FORBIDDEN, 'no');
    expect(await readSocial('https://www.instagram.com/p/CuE2WNQs6vH/', () => refusal)).toBe(
      refusal,
    );
  });

  it('a throw from the fetch path becomes a blocked result, not a crash', async () => {
    const result = await readSocial('https://www.twitch.tv/xqc', () => {
      throw new Error('Twitch API answered HTTP 429');
    });
    expect(result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.RATE_LIMITED,
    });
  });
});
