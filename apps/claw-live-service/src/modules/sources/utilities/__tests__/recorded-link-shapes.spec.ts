// Recorded-video link shapes the Highlight platform matrix (2026-12-05) found rejected or rewritten.
// Parsing only: nothing here is fetched.

import { LivePlatform } from '../../../../generated/prisma';
import { resolvePlatformUrl } from '../platform-registry.utility';

const resolve = (value: string) => resolvePlatformUrl(new URL(value));
const watch = (value: string) => resolve(value)?.match.watchUrl ?? null;

describe('Kick clips', () => {
  it.each([
    [
      'https://kick.com/spreen/clips/clip_01J8RGZRKHXHXXKJEHGRM932A5',
      'https://kick.com/spreen/clips/clip_01J8RGZRKHXHXXKJEHGRM932A5',
    ],
    [
      'https://www.kick.com/MxDdy?clip=clip_01GYXVB5Y8PWAPWCWMSBCFB05X&utm=1',
      'https://kick.com/mxddy/clips/clip_01GYXVB5Y8PWAPWCWMSBCFB05X',
    ],
  ])('keeps the clip: %s', (value, expected) => {
    const match = resolve(value)?.match;
    expect(match?.watchUrl).toBe(expected);
    expect(match?.id.startsWith('clip:clip_')).toBe(true);
    // A clip has no channel player or chat.
    expect([match?.embedUrl, match?.chatEmbedUrl]).toEqual([null, null]);
  });

  it.each([
    'https://kick.com/spreen/clips',
    'https://kick.com/spreen/clips/not-a-clip',
    'https://kick.com/spreen/clips/clip_../x',
  ])('never rewrites %s to the live channel', (value) => {
    expect(resolve(value)).toBeNull();
  });

  it('leaves the channel link (Live) as it was', () => {
    expect(resolve('https://kick.com/xqc')?.match.id).toBe('xqc');
  });
});

describe('Bilibili av ids', () => {
  it('takes a 15 digit av id', () => {
    expect(watch('https://www.bilibili.com/video/av114868162141203')).toBe(
      'https://www.bilibili.com/video/av114868162141203',
    );
  });

  it('still bounds the id', () => {
    expect(resolve(`https://www.bilibili.com/video/av${'1'.repeat(20)}`)).toBeNull();
  });
});

describe('identifying query params are kept', () => {
  it.each([
    [
      'https://www.douyu.com/topic/ydxc?rid=6560603&x=1',
      'https://www.douyu.com/topic/ydxc?rid=6560603',
    ],
    [
      'https://www.showroom-live.com/episode/watch?id=214',
      'https://www.showroom-live.com/episode/watch?id=214',
    ],
    [
      'https://steamcommunity.com/sharedfiles/filedetails/?id=3544291945&searchtext=a',
      'https://steamcommunity.com/sharedfiles/filedetails?id=3544291945',
    ],
    [
      'https://www.lrt.lt/mediateka/video/auksinis-protas-vasara?episode=2000420320',
      'https://www.lrt.lt/mediateka/video/auksinis-protas-vasara?episode=2000420320',
    ],
    [
      'https://tunein.com/podcasts/The-BOB--TOM-Show-Free-Podcast-p20069/?topicId=174556405',
      'https://tunein.com/podcasts/The-BOB--TOM-Show-Free-Podcast-p20069?topicId=174556405',
    ],
  ])('%s', (value, expected) => {
    expect(watch(value)).toBe(expected);
  });

  it('gives two videos of one path two identities, and drops a value that is not a plain id', () => {
    const one = resolve('https://www.showroom-live.com/episode/watch?id=214')?.match.id;
    const two = resolve('https://www.showroom-live.com/episode/watch?id=215')?.match.id;
    expect(one).not.toBe(two);
    expect(watch('https://www.showroom-live.com/episode/watch?id=a%20b%26c')).toBe(
      'https://www.showroom-live.com/episode/watch',
    );
  });
});

describe('Dropbox file names with spaces', () => {
  it.each([
    [
      'https://www.dropbox.com/s/nelirfsxnmcfbfh/youtube-dl%20test%20video.mp4?dl=0',
      'https://www.dropbox.com/s/nelirfsxnmcfbfh/youtube-dl%20test%20video.mp4',
    ],
    [
      "https://www.dropbox.com/scl/fi/abc123/Ann's (final) cut.mp4?rlkey=k1&dl=0",
      "https://www.dropbox.com/scl/fi/abc123/Ann's%20(final)%20cut.mp4?rlkey=k1",
    ],
  ])('keeps the name encoded: %s', (value, expected) => {
    expect(watch(value)).toBe(expected);
  });

  it.each([
    'https://www.dropbox.com/s/abc/a%2F..%2Fb.mp4',
    'https://www.dropbox.com/s/abc/a%3Fb.mp4',
    'https://www.dropbox.com/s/abc/a%23b.mp4',
    'https://www.dropbox.com/s/abc/a%0Ab.mp4',
    'https://www.dropbox.com/s/abc/100%25.mp4',
  ])('still refuses %s', (value) => {
    expect(resolve(value)).toBeNull();
  });

  it('gives no other platform spaces', () => {
    expect(resolve('https://streamable.com/a%20b')).toBeNull();
  });
});

describe('recorded shapes of CHZZK, SOOP and Telegram', () => {
  it.each([
    [
      'https://chzzk.naver.com/video/1980',
      LivePlatform.CHZZK,
      'https://chzzk.naver.com/video/1980',
    ],
    [
      'https://vod.sooplive.com/player/192805325',
      LivePlatform.SOOP,
      'https://vod.sooplive.com/player/192805325',
    ],
    [
      'https://vod.sooplive.co.kr/PLAYER/STATION/20515605?x=1',
      LivePlatform.SOOP,
      'https://vod.sooplive.com/player/20515605',
    ],
    [
      'https://vod.afreecatv.com/player/20515605',
      LivePlatform.SOOP,
      'https://vod.sooplive.com/player/20515605',
    ],
    ['https://t.me/europa_press/613', LivePlatform.TELEGRAM, 'https://t.me/europa_press/613'],
    [
      'https://telegram.me/Europa_Press/613?single&x=1',
      LivePlatform.TELEGRAM,
      'https://t.me/europa_press/613?single',
    ],
  ])('%s', (value, platform, expected) => {
    const resolved = resolve(value);
    expect(resolved?.definition.platform).toBe(platform);
    expect(resolved?.match.watchUrl).toBe(expected);
  });

  it.each([
    'https://chzzk.naver.com/video/abc',
    'https://chzzk.naver.com/video/1980/extra',
    'https://vod.sooplive.com/player/abc',
    'https://vod.sooplive.com/',
    'https://vod.sooplive.com/station/20515605',
    'https://t.me/europa_press/abc',
    'https://t.me/europa_press/613/9',
    'https://t.me/s/europa_press',
    'https://t.me/c/123456/7',
  ])('still refuses %s', (value) => {
    expect(resolve(value)).toBeNull();
  });
});
