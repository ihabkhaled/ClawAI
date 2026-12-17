import { type Mock } from 'vitest';

import { FreeSourceRateLimitedError } from '../errors/free-source-rate-limited.error';
import { freeSourceGet } from '../utilities/free-source-http.utility';

const pinnedFetchMock = vi.hoisted(() => vi.fn());
vi.mock('../../fetch/utilities/pinned-fetch.utility', () => ({ pinnedFetch: pinnedFetchMock }));
vi.mock('../../../common/utilities/dns-guard.utility', () => ({
  resolvePinnedAddress: vi.fn().mockResolvedValue({ address: '93.184.216.34', family: 4 }),
}));

const HOSTS = new Set(['api.gdeltproject.org']);
const reply = (
  status: number,
  body: string,
  location: string | null = null,
): Record<string, unknown> => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name: string) => (name === 'location' ? location : null) },
  body: new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  }),
});

function options(overrides: Record<string, unknown> = {}) {
  return {
    label: 'GDELT',
    hosts: HOSTS,
    maxBytes: 100,
    timeoutMs: 1000,
    beforeCall: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('freeSourceGet', () => {
  beforeEach(() => pinnedFetchMock.mockReset());

  it('sends the honest bot name over a pinned connection and returns the text', async () => {
    pinnedFetchMock.mockResolvedValueOnce(reply(200, '{"ok":true}'));
    const opts = options();
    await expect(
      freeSourceGet('https://api.gdeltproject.org/api/v2/doc/doc?q=1', opts),
    ).resolves.toBe('{"ok":true}');
    expect(opts.beforeCall).toHaveBeenCalledOnce();
    const init = (pinnedFetchMock as Mock).mock.calls[0]?.[2] as {
      headers: Record<string, string>;
    };
    expect(init.headers['User-Agent']).toMatch(/^ClawAI-ResearchBot/u);
  });

  it.each([
    'http://api.gdeltproject.org/x',
    'https://api.gdeltproject.org:8443/x',
    'https://user:pw@api.gdeltproject.org/x',
    'https://evil.example.org/x',
    'https://127.0.0.1/x',
    'nonsense',
  ])('refuses %s before anything is sent or waited for', async (url) => {
    const opts = options();
    await expect(freeSourceGet(url, opts)).rejects.toThrow();
    expect(pinnedFetchMock).not.toHaveBeenCalled();
    expect(opts.beforeCall).not.toHaveBeenCalled();
  });

  it('never follows a redirect, not even to an allowed host', async () => {
    pinnedFetchMock.mockResolvedValueOnce(reply(302, '', 'https://api.gdeltproject.org/other'));
    await expect(freeSourceGet('https://api.gdeltproject.org/x', options())).rejects.toThrow(
      /redirect/iu,
    );
    expect(pinnedFetchMock).toHaveBeenCalledOnce();
  });

  it('turns 429 into a rate-limit error and other failures into plain errors', async () => {
    pinnedFetchMock.mockResolvedValueOnce(reply(429, 'slow down'));
    await expect(freeSourceGet('https://api.gdeltproject.org/x', options())).rejects.toBeInstanceOf(
      FreeSourceRateLimitedError,
    );
    pinnedFetchMock.mockResolvedValueOnce(reply(504, '<html>'));
    await expect(freeSourceGet('https://api.gdeltproject.org/x', options())).rejects.toThrow(
      /HTTP 504/u,
    );
  });

  it('refuses a reply bigger than the cap', async () => {
    pinnedFetchMock.mockResolvedValueOnce(reply(200, 'x'.repeat(500)));
    await expect(freeSourceGet('https://api.gdeltproject.org/x', options())).rejects.toThrow(
      /max size/u,
    );
  });
});
