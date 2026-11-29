import { HighlightVisibility } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: vi.fn(async () => ({ data: {}, status: 200 })),
    post: vi.fn(async () => ({ data: {}, status: 200 })),
    put: vi.fn(async () => ({ data: {}, status: 200 })),
    patch: vi.fn(async () => ({ data: {}, status: 200 })),
    delete: vi.fn(async () => ({ data: {}, status: 202 })),
  },
}));

afterEach(() => vi.clearAllMocks());

describe('highlight repositories', () => {
  it('sends the idempotency key when creating a job and when publishing', async () => {
    await highlightRepository.createJob({} as never, 'key-1');
    await highlightRepository.publishClip(
      'clip-1',
      {
        accountId: 'a',
        aspect: 'PORTRAIT' as never,
        visibility: HighlightVisibility.PRIVATE,
        madeForKids: false,
        paidPromotion: false,
        syntheticMedia: false,
      },
      'key-2',
    );
    expect(vi.mocked(apiClient.post).mock.calls.map((call) => [call[0], call[2]])).toEqual([
      ['/highlights/jobs', { headers: { 'Idempotency-Key': 'key-1' } }],
      ['/highlights/clips/clip-1/publications', { headers: { 'Idempotency-Key': 'key-2' } }],
    ]);
  });

  it('pages jobs by cursor and encodes ids in paths', async () => {
    await highlightRepository.listJobs(null);
    await highlightRepository.listJobs('next');
    await highlightRepository.getJob('a/../b');
    expect(vi.mocked(apiClient.get).mock.calls).toEqual([
      ['/highlights/jobs', { limit: '20' }],
      ['/highlights/jobs', { limit: '20', cursor: 'next' }],
      ['/highlights/jobs/a%2F..%2Fb'],
    ]);
  });

  it('never sends an empty client secret', async () => {
    const base = { clientId: 'id', redirectUri: 'https://x/highlights/youtube/callback' };
    await highlightAdminRepository.saveYoutubeApp({ ...base, clientSecret: '', enabled: true });
    await highlightAdminRepository.saveYoutubeApp({ ...base, clientSecret: 's', enabled: true });
    const bodies = vi.mocked(apiClient.put).mock.calls.map((call) => call[1]);
    expect(bodies[0]).toEqual({ ...base, enabled: true });
    expect(bodies[1]).toEqual({ ...base, enabled: true, clientSecret: 's' });
  });
});
