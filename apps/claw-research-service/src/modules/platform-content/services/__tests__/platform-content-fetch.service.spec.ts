import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentFetchService } from '../platform-content-fetch.service';

const platformApiGet = vi.hoisted(() => vi.fn());
vi.mock('../../../platforms/utilities/platform-http.utility', () => ({ platformApiGet }));

const signal = new AbortController().signal;

describe('PlatformContentFetchService', () => {
  const scan = vi.fn();
  const service = new PlatformContentFetchService({ scan } as never);
  const ctx = service.createContext(signal, ['www.youtube.com']);

  beforeEach(() => {
    platformApiGet.mockReset();
    scan.mockReset();
  });

  it.each([
    'https://evil.example/oembed',
    'https://www.youtube.com.evil.example/oembed',
    'http://www.youtube.com/oembed',
    'https://169.254.169.254/latest/meta-data',
    'not a url',
  ])('never fetches %s (outside the adapter hosts)', async (url) => {
    const result = await ctx.fetchPublic(url, { accept: 'application/json' });
    expect(result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.UNSUPPORTED,
    });
    expect(platformApiGet).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
  });

  it('scans the body before it is returned', async () => {
    platformApiGet.mockResolvedValue('{"title":"t"}');
    scan.mockResolvedValue({ clean: true });
    const result = await ctx.fetchPublic('https://www.youtube.com/oembed?url=x', {
      accept: 'application/json',
    });
    expect(result).toMatchObject({ text: '{"title":"t"}' });
    expect(scan).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'application/json' }));
  });

  it('a scan refusal returns no text', async () => {
    platformApiGet.mockResolvedValue('<html>bad</html>');
    scan.mockResolvedValue({ clean: false, reason: 'scanner unavailable' });
    const result = await ctx.fetchPublic('https://www.youtube.com/x', { accept: 'text/html' });
    expect(result).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.SCAN_REFUSED,
    });
    expect(result).not.toHaveProperty('text');
  });

  it.each([
    [404, PlatformContentBlockedReason.NOT_FOUND],
    [401, PlatformContentBlockedReason.LOGIN_WALL],
    [403, PlatformContentBlockedReason.FORBIDDEN],
    [429, PlatformContentBlockedReason.RATE_LIMITED],
    [500, PlatformContentBlockedReason.UNAVAILABLE],
  ])('maps HTTP %i to %s and never scans', async (status, reason) => {
    platformApiGet.mockRejectedValue(
      new Error(`www.youtube.com API answered HTTP ${String(status)}`),
    );
    const result = await ctx.fetchPublic('https://www.youtube.com/x', {
      accept: 'application/json',
    });
    expect(result).toMatchObject({ blocked: true, reason });
    expect(scan).not.toHaveBeenCalled();
  });
});
