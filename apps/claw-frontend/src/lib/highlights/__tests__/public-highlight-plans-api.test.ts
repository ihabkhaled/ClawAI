import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fetchPublicHighlightPlanLimits,
  getLiveServiceOrigin,
} from '@/lib/highlights/public-highlight-plans-api';

const FREE_ROW = {
  slug: 'free',
  enabled: true,
  jobsPerMonth: 10,
  jobsPerDay: 3,
  maxSourceSeconds: 1800,
  maxClips: 10,
  maxOutputHeight: 720,
  concurrentJobs: 1,
};

const fetchMock = vi.fn<typeof fetch>();

function answer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LIVE_SERVICE_URL', 'https://live.internal/');
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('fetchPublicHighlightPlanLimits', () => {
  it('reads the public route on the internal address and asks again after 60 seconds', async () => {
    fetchMock.mockResolvedValue(answer({ policyVersion: 5, plans: [FREE_ROW] }));

    const plans = await fetchPublicHighlightPlanLimits();

    expect(plans).toEqual([FREE_ROW]);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://live.internal/api/v1/highlights/plans');
    expect(init).toMatchObject({ next: { revalidate: 60 } });
    // A figure is never kept forever: no `force-cache`, no `revalidate: false`.
    expect(init).not.toMatchObject({ cache: 'force-cache' });
  });

  it('returns null without a request when the service address is not set', async () => {
    vi.stubEnv('LIVE_SERVICE_URL', '  ');

    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getLiveServiceOrigin()).toBeNull();
  });

  it('returns null on a 503, so the page draws no numbers', async () => {
    fetchMock.mockResolvedValue(answer({ message: 'policy unavailable' }, 503));

    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
  });

  it('returns null when the service cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
  });

  it('returns null for a body that is not the contract, and for a plan list with no usable row', async () => {
    fetchMock.mockResolvedValueOnce(answer({ unexpected: true }));
    fetchMock.mockResolvedValueOnce(answer({ policyVersion: 1, plans: [{ slug: 'free' }] }));
    fetchMock.mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
    expect(await fetchPublicHighlightPlanLimits()).toBeNull();
  });

  it('never invents a row: a plan the route did not send is not in the answer', async () => {
    fetchMock.mockResolvedValue(
      answer({ policyVersion: 5, plans: [FREE_ROW, { ...FREE_ROW, slug: 'old', enabled: false }] }),
    );

    expect((await fetchPublicHighlightPlanLimits())?.map((plan) => plan.slug)).toEqual(['free']);
  });
});
