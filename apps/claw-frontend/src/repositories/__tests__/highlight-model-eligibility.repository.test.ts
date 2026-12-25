// The judge list is asked in parts: one part that fails must not empty the whole list.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { apiClient } from '@/services/shared/api-client';

vi.mock('@/services/shared/api-client', () => ({ apiClient: { post: vi.fn() } }));

type Body = { models: { provider: string; model: string }[] };

const post = vi.mocked(apiClient.post);
const refs = Array.from({ length: 450 }, (_, index) => ({
  provider: 'GEMINI',
  model: `m${String(index)}`,
}));
const answered = (body: unknown): never =>
  ({
    data: {
      models: (body as Body).models.map((ref) => ({
        ...ref,
        supportsVision: false,
        refusal: null,
      })),
    },
  }) as never;
const firstOf = (body: unknown): string => (body as Body).models[0]?.model ?? '';

describe('checkModelEligibility', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('keeps the parts that answered, without the models of the failed one', async () => {
    post.mockImplementation(async (_url, body) => {
      if (firstOf(body) === 'm200') {
        throw new Error('down');
      }
      return answered(body);
    });

    const models = await highlightRepository.checkModelEligibility(refs);

    expect(models).toHaveLength(250);
    expect(models.some((view) => view.model === 'm200')).toBe(false);
    expect(post).toHaveBeenCalledTimes(4);
  });

  it('asks a failed part once more', async () => {
    let failures = 1;
    post.mockImplementation(async (_url, body) => {
      if (firstOf(body) === 'm200' && failures-- > 0) {
        throw new Error('slow');
      }
      return answered(body);
    });

    await expect(highlightRepository.checkModelEligibility(refs)).resolves.toHaveLength(450);
    expect(post).toHaveBeenCalledTimes(4);
  });

  it('fails when nothing answered', async () => {
    post.mockRejectedValue(new Error('down'));

    await expect(highlightRepository.checkModelEligibility(refs)).rejects.toThrow('down');
    expect(post).toHaveBeenCalledTimes(6);
  });
});
