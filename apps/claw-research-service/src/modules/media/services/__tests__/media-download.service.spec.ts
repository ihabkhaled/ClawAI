import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RobotsOutcome } from '../../../fetch/enums/robots-outcome.enum';
import { SPEECH_MEDIA_MAX_BYTES } from '../../constants/media-speech.constants';
import { SpeechRefusal } from '../../enums/speech-refusal.enum';
import { MediaDownloadService } from '../media-download.service';
import type { RobotsPolicyService } from '../../../fetch/services/robots-policy.service';

const pinned = vi.hoisted(() => ({ pinnedFetch: vi.fn() }));
vi.mock('../../../fetch/utilities/pinned-fetch.utility', () => pinned);
// Empty domain lists, so the spec needs no database or broker address in the environment.
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ RESEARCH_DOMAIN_ALLOWLIST: [], RESEARCH_DOMAIN_BLOCKLIST: [] }) },
}));

const audio = (init: Partial<{ status: number; headers: Record<string, string> }> = {}): Response =>
  new Response(new Uint8Array([1, 2, 3, 4]), {
    status: init.status ?? 200,
    headers: init.headers ?? { 'content-type': 'audio/mpeg' },
  });

function service(outcome: (url: string) => RobotsOutcome = () => RobotsOutcome.ALLOWED): {
  downloader: MediaDownloadService;
  evaluate: ReturnType<typeof vi.fn>;
} {
  const evaluate = vi.fn(async (url: string) => ({
    outcome: outcome(url),
    robotsUrl: `${new URL(url).origin}/robots.txt`,
    crawlDelayMs: null,
  }));
  return {
    downloader: new MediaDownloadService({ evaluate } as unknown as RobotsPolicyService),
    evaluate,
  };
}

const download = (
  downloader: MediaDownloadService,
  url: string,
): ReturnType<typeof downloader.download> => downloader.download(url, 5_000);

describe('MediaDownloadService: one pinned, robots-checked, bounded download', () => {
  beforeEach(() => {
    pinned.pinnedFetch.mockReset();
  });

  it('returns the bytes and type of an audio file', async () => {
    pinned.pinnedFetch.mockResolvedValue(audio());
    const result = await download(service().downloader, 'https://media.example.org/a.mp3');
    expect(result).toMatchObject({ ok: true, mimeType: 'audio/mpeg', fileName: 'a.mp3' });
    expect(result.ok && result.bytes.length).toBe(4);
  });

  it.each([RobotsOutcome.DISALLOWED, RobotsOutcome.UNREACHABLE])(
    'asks nothing of the site when robots.txt says %s',
    async (robots) => {
      const result = await download(
        service(() => robots).downloader,
        'https://media.example.org/a.mp3',
      );
      expect(result).toEqual({ ok: false, reason: SpeechRefusal.ROBOTS });
      expect(pinned.pinnedFetch).not.toHaveBeenCalled();
    },
  );

  it.each(['http://127.0.0.1/a.mp3', 'http://169.254.169.254/a.mp3', 'http://10.0.0.8/a.mp3'])(
    'never requests a private address: %s',
    async (url) => {
      const result = await download(service().downloader, url);
      expect(result).toEqual({ ok: false, reason: SpeechRefusal.UNSAFE_ADDRESS });
      expect(pinned.pinnedFetch).not.toHaveBeenCalled();
    },
  );

  it('refuses a refused site without asking it or its robots.txt anything', async () => {
    const { downloader, evaluate } = service();
    expect(await download(downloader, 'https://r1.googlevideo.com/a.mp4')).toEqual({
      ok: false,
      reason: SpeechRefusal.REFUSED_SITE,
    });
    expect(evaluate).not.toHaveBeenCalled();
    expect(pinned.pinnedFetch).not.toHaveBeenCalled();
  });

  it('checks every redirect hop before requesting it: a refused site is never reached', async () => {
    pinned.pinnedFetch.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://r1.googlevideo.com/videoplayback.mp4' },
      }),
    );
    const result = await download(service().downloader, 'https://media.example.org/a.mp3');
    expect(result).toEqual({ ok: false, reason: SpeechRefusal.REFUSED_SITE });
    expect(pinned.pinnedFetch).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect to a private address without requesting it', async () => {
    pinned.pinnedFetch.mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/x.mp3' } }),
    );
    const result = await download(service().downloader, 'https://media.example.org/a.mp3');
    expect(result).toEqual({ ok: false, reason: SpeechRefusal.UNSAFE_ADDRESS });
    expect(pinned.pinnedFetch).toHaveBeenCalledTimes(1);
  });

  it('asks robots.txt again for the redirect target', async () => {
    pinned.pinnedFetch.mockResolvedValue(
      new Response(null, { status: 302, headers: { location: 'https://cdn.example.net/a.mp3' } }),
    );
    const { downloader } = service((url) =>
      new URL(url).hostname === 'cdn.example.net'
        ? RobotsOutcome.DISALLOWED
        : RobotsOutcome.ALLOWED,
    );
    expect(await download(downloader, 'https://media.example.org/a.mp3')).toEqual({
      ok: false,
      reason: SpeechRefusal.ROBOTS,
    });
    expect(pinned.pinnedFetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 429, 451, 503])(
    'takes HTTP %i as a refusal: one request, no other way in',
    async (status) => {
      pinned.pinnedFetch.mockResolvedValue(audio({ status }));
      expect(await download(service().downloader, 'https://media.example.org/a.mp3')).toEqual({
        ok: false,
        reason: SpeechRefusal.SITE_REFUSED,
      });
      expect(pinned.pinnedFetch).toHaveBeenCalledTimes(1);
    },
  );

  it('refuses a web page that only looks like a media link', async () => {
    pinned.pinnedFetch.mockResolvedValue(audio({ headers: { 'content-type': 'text/html' } }));
    expect(await download(service().downloader, 'https://media.example.org/a.mp3')).toEqual({
      ok: false,
      reason: SpeechRefusal.NOT_MEDIA,
    });
  });

  it('refuses a declared size over the cap before reading the body', async () => {
    pinned.pinnedFetch.mockResolvedValue(
      audio({
        headers: {
          'content-type': 'audio/mpeg',
          'content-length': String(SPEECH_MEDIA_MAX_BYTES + 1),
        },
      }),
    );
    expect(await download(service().downloader, 'https://media.example.org/a.mp3')).toEqual({
      ok: false,
      reason: SpeechRefusal.TOO_LARGE,
    });
  });

  it('stops reading a body that grows past the cap', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    pinned.pinnedFetch.mockResolvedValue(
      new Response(body, { status: 200, headers: { 'content-type': 'video/mp4' } }),
    );
    expect(await download(service().downloader, 'https://media.example.org/a.mp4')).toEqual({
      ok: false,
      reason: SpeechRefusal.TOO_LARGE,
    });
    expect(sent).toBeLessThan(30);
  });

  it('answers a network failure as an unreachable file', async () => {
    pinned.pinnedFetch.mockRejectedValue(new Error('socket hang up'));
    expect(await download(service().downloader, 'https://media.example.org/a.mp3')).toEqual({
      ok: false,
      reason: SpeechRefusal.UNREACHABLE,
    });
  });
});
