import { describe, expect, it } from 'vitest';

import { isRefusedMediaUrl, selectUserMedia } from '../user-media.utility';

const pick = (
  userMediaUrls: string[] | undefined,
  written: string[],
  excluded: string[] = [],
): ReturnType<typeof selectUserMedia> =>
  selectUserMedia({
    userMediaUrls,
    writtenUrls: written,
    excludes: (url) => excluded.includes(url),
  });

describe('selectUserMedia: only media the user provided', () => {
  const talk = 'https://media.example.org/talks/session.mp3';

  it('picks a direct media link the user wrote and the caller marked as theirs', () => {
    const picked = pick([talk], [talk, 'https://example.org/page']);
    expect(picked.target).toBe(talk);
    expect(picked.pageUrls).toEqual(['https://example.org/page']);
    expect(picked.skipped).toBe(0);
  });

  it('transcribes nothing when the caller marks nothing, even for a media link in the intent', () => {
    expect(pick(undefined, [talk])).toEqual({ target: null, pageUrls: [talk], skipped: 0 });
    expect(pick([], [talk]).target).toBeNull();
  });

  it('ignores a marked address that is not in the request', () => {
    expect(pick([talk], ['https://example.org/page']).target).toBeNull();
  });

  it('ignores a marked address that is not a direct media file', () => {
    const page = 'https://example.org/watch?v=1';
    expect(pick([page], [page])).toEqual({ target: null, pageUrls: [page], skipped: 0 });
  });

  it('never opens it twice in one turn', () => {
    expect(pick([talk], [talk], [talk])).toEqual({ target: null, pageUrls: [], skipped: 0 });
  });

  it('takes one file per run and counts the rest', () => {
    const second = 'https://media.example.org/talks/two.m4a';
    const picked = pick([talk, second], [talk, second]);
    expect(picked.target).toBe(talk);
    expect(picked.skipped).toBe(1);
    expect(picked.pageUrls).toEqual([]);
  });

  it.each([
    'https://www.youtube.com/videoplayback.mp4',
    'https://r1---sn.googlevideo.com/a.webm',
    'https://youtu.be/a.mp4',
    'https://v16.tiktokcdn.com/a.mp4',
    'https://video.twimg.com/a.mp4',
    'https://scontent.cdninstagram.com/a.mp4',
    'https://video.fbcdn.net/a.mp4',
    'https://vod.vimeocdn.com/a.mp4',
    'https://cf-media.sndcdn.com/a.mp3',
    'https://p.scdn.co/a.mp3',
    'https://v.redd.it/x/a.mp4',
    'https://YOUTUBE.com./a.mp4',
  ])('refuses a site whose rules forbid downloading its media: %s', (url) => {
    expect(isRefusedMediaUrl(url)).toBe(true);
  });

  it('does not refuse a host that only ends in the same letters', () => {
    expect(isRefusedMediaUrl('https://notyoutube.com/a.mp4')).toBe(false);
    expect(isRefusedMediaUrl('https://example.org/a.mp3')).toBe(false);
  });

  it('refuses anything that is not a plain http(s) address without credentials', () => {
    expect(isRefusedMediaUrl('ftp://example.org/a.mp3')).toBe(true);
    expect(isRefusedMediaUrl('https://user:pass@example.org/a.mp3')).toBe(true);
    expect(isRefusedMediaUrl('not a url')).toBe(true);
  });
});
