import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHighlightModelEligibility } from '@/hooks/highlights/use-highlight-model-eligibility';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import type { GroupedModels } from '@/types';

import { createHighlightWrapper } from './highlight-query-wrapper';

vi.mock('@/repositories/highlights/highlight.repository', () => ({
  highlightRepository: { checkModelEligibility: vi.fn() },
}));

const check = vi.mocked(highlightRepository.checkModelEligibility);
const groups: GroupedModels[] = [
  {
    provider: 'GEMINI',
    label: 'Google Gemini',
    models: ['a', 'b'].map((model) => ({ provider: 'GEMINI', model, displayName: model })),
  },
];
const answer = (model: string): never =>
  ({ provider: 'GEMINI', model, supportsVision: true, refusal: null }) as never;

describe('useHighlightModelEligibility', () => {
  beforeEach(() => {
    check.mockReset();
  });

  it.each([
    ['part', ['a'], true],
    ['all', ['a', 'b'], false],
  ])('knows when %s of the models were answered', async (_label, answered, isPartial) => {
    check.mockResolvedValue(answered.map(answer));

    const { result } = renderHook(() => useHighlightModelEligibility(groups), {
      wrapper: createHighlightWrapper(),
    });

    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    expect(result.current.isPartial).toBe(isPartial);
    expect(result.current.isError).toBe(false);
  });
});
