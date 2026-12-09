import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { blocked } from '../../utilities/blocked.utility';
import { readSocial } from './social-test-helpers';

const KICK_CHANNEL = JSON.stringify({
  id: 668,
  slug: 'xqc',
  is_banned: false,
  playback_url: 'https://playback.example/x.m3u8?token=SECRET',
  followersCount: 1938680,
  livestream: null,
  user: { username: 'xQc', bio: 'THE JUICER.', profile_pic: 'https://files.kick.com/p.webp' },
});

describe('Kick adapter', () => {
  it('channel: username, bio, followers, offline state, never the playback token', async () => {
    const seen: string[] = [];
    const result = await readSocial('https://kick.com/xqc', () => KICK_CHANNEL, seen);
    expect(result).toMatchObject({
      platform: 'Kick',
      author: 'xQc',
      title: 'xQc on Kick',
      thumbnailUrl: 'https://files.kick.com/p.webp',
    });
    const caption = (result as { caption: string }).caption;
    expect(caption).toContain('THE JUICER.');
    expect(caption).toContain('Offline when read.');
    expect(caption).toContain('1938680 followers');
    expect(JSON.stringify(result)).not.toContain('SECRET');
    expect(seen).toEqual(['https://kick.com/api/v1/channels/xqc']);
  });

  it('a live channel shows the stream title and viewers', async () => {
    const live = JSON.stringify({
      slug: 'xqc',
      user: { username: 'xQc' },
      livestream: {
        session_title: 'Playing games',
        viewer_count: 900,
        thumbnail: { url: 'https://images.kick.com/t.jpg' },
      },
    });
    const result = await readSocial('https://kick.com/xqc', () => live);
    expect((result as { caption: string }).caption).toContain('Live now: Playing games.');
    expect(result).toMatchObject({ thumbnailUrl: 'https://images.kick.com/t.jpg' });
  });

  it('a clip URL reads the public clip endpoint', async () => {
    const seen: string[] = [];
    const clip = JSON.stringify({
      clip: {
        title: 'Big play',
        creator: { username: 'fan' },
        created_at: '2026-12-01T10:00:00Z',
        view_count: 7,
      },
    });
    const result = await readSocial('https://kick.com/xqc/clips/clip_01HABCDEFG', () => clip, seen);
    expect(result).toMatchObject({
      title: 'Big play',
      author: 'fan',
      publishedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(seen).toEqual(['https://kick.com/api/v2/clips/clip_01HABCDEFG']);
  });

  it('a banned channel and a refusal are not content', async () => {
    expect(
      await readSocial('https://kick.com/xqc', () => '{"slug":"xqc","is_banned":true}'),
    ).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
    const refusal = blocked(PlatformContentBlockedReason.FORBIDDEN, 'no');
    expect(await readSocial('https://kick.com/xqc', () => refusal)).toBe(refusal);
  });
});

const BILI_URL = 'https://www.bilibili.com/video/BV1xx411c7mD/';
const BILI_VIEW = JSON.stringify({
  code: 0,
  data: {
    aid: 2,
    title: '字幕君交流场所',
    desc: 'www',
    pic: 'https://i0.hdslb.com/bfs/archive/transparent.png',
    pubdate: 1252458549,
    owner: { name: '碧诗' },
    stat: { view: 5667729, like: 280038, reply: 89912 },
  },
});

function biliComments(count: number): string {
  return JSON.stringify({
    code: 0,
    data: {
      replies: Array.from({ length: count }, (_, index) => ({
        member: { uname: `u${index}` },
        content: { message: `c${index}` },
        ctime: 1252458600,
      })),
    },
  });
}

describe('Bilibili adapter', () => {
  it('reads title, author, date, description, counts and up to 20 comments', async () => {
    const seen: string[] = [];
    const result = await readSocial(
      BILI_URL,
      (url) => (url.includes('/reply/') ? biliComments(40) : BILI_VIEW),
      seen,
    );
    expect(result).toMatchObject({
      platform: 'Bilibili',
      title: '字幕君交流场所',
      author: '碧诗',
      publishedAt: '2009-09-09T01:09:09.000Z',
      warnings: [],
    });
    expect((result as { comments: unknown[] }).comments).toHaveLength(20);
    expect((result as { caption: string }).caption).toContain('5667729 views');
    expect(new Set(seen.map((url) => new URL(url).hostname))).toEqual(
      new Set(['api.bilibili.com']),
    );
  });

  it('keeps the video and warns when comments need a login', async () => {
    const result = await readSocial(BILI_URL, (url) =>
      url.includes('/reply/') ? '{"code":-412}' : BILI_VIEW,
    );
    expect(result).toMatchObject({
      comments: [],
      warnings: ['comments could not be read without a sign-in'],
    });
  });

  it('maps API codes to honest outcomes', async () => {
    expect(await readSocial(BILI_URL, () => '{"code":-404}')).toMatchObject({
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
    expect(await readSocial(BILI_URL, () => '{"code":-412}')).toMatchObject({
      reason: PlatformContentBlockedReason.FORBIDDEN,
    });
    expect(await readSocial(BILI_URL, () => '{"code":99999}')).toMatchObject({
      reason: PlatformContentBlockedReason.UNAVAILABLE,
    });
  });
});
