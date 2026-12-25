import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { VideoDownloaderHealthClient } from '../video-downloader-health.client';

describe('VideoDownloaderHealthClient', () => {
  const remote = { url: 'http://video-downloader:8099', proxyHost: 'live-egress' };

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('asks the downloader health route and follows no redirect', async () => {
    vi.spyOn(AppConfig, 'ytdlpRemote').mockReturnValue(remote);
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(new VideoDownloaderHealthClient().ping()).resolves.toBe(true);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('http://video-downloader:8099/health');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
  });

  it.each([
    ['refuses the connection', vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))],
    ['answers an error', vi.fn().mockResolvedValue(new Response('no', { status: 503 }))],
  ])('is false when the downloader %s', async (_name, fetchMock) => {
    vi.spyOn(AppConfig, 'ytdlpRemote').mockReturnValue(remote);
    vi.stubGlobal('fetch', fetchMock);

    await expect(new VideoDownloaderHealthClient().ping()).resolves.toBe(false);
  });

  it('is null, and asks nothing, when no downloader is configured', async () => {
    vi.spyOn(AppConfig, 'ytdlpRemote').mockReturnValue(undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(new VideoDownloaderHealthClient().ping()).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
