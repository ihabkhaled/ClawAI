import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

const push = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

// A surface send that asked for a file itself (ADR-315): no lane ran, so the surface must not wait.
describe('a file answer from Compare, Consensus or Escalation', () => {
  it('opens the thread that holds the reply', () => {
    const { result } = renderHook(() => useDeepResearchHandover());

    expect(result.current.handOver({ threadId: 't1', fileAnswer: true })).toBe(true);
    expect(push).toHaveBeenCalledWith(expect.stringContaining('t1'));
  });

  it('gives the surface nothing to poll', () => {
    expect(withoutDeepResearchStart({ fileAnswer: true })).toBeUndefined();
  });

  it('leaves an ordinary send alone', () => {
    const { result } = renderHook(() => useDeepResearchHandover());

    expect(result.current.handOver({ threadId: 't2' })).toBe(false);
    expect(withoutDeepResearchStart({ fileAnswer: false })).toEqual({ fileAnswer: false });
  });
});
