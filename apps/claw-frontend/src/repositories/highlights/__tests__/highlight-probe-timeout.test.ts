import { describe, expect, it, vi } from 'vitest';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { post: vi.fn(() => Promise.resolve({ data: {}, status: 200 })) },
}));

describe('highlightRepository.probeSource', () => {
  it('waits longer than the server can take to check a refused link', async () => {
    await highlightRepository.probeSource({ url: 'https://youtu.be/jNQXAC9IVRw' });
    const options = vi.mocked(apiClient.post).mock.calls[0]?.[2];
    // Our own attempts (55 s) plus the paid service's default wait (120 s).
    expect(options?.timeout).toBeGreaterThan(175_000);
  });
});
