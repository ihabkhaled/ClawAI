import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useFreeCreditNotice } from '@/hooks/billing/use-free-credit-notice';
import { creditRepository } from '@/repositories/credit/credit.repository';
import type { UseFreeCreditNoticeInput } from '@/types/credit-hook.types';

vi.mock('@/repositories/credit/credit.repository', () => ({
  creditRepository: { getNotice: vi.fn() },
}));

const getNotice = vi.mocked(creditRepository.getNotice);

function run(planSlug: string, adminBypass: boolean, meteringEnabled: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wallet = { adminBypass, meteringEnabled } as UseFreeCreditNoticeInput['wallet'];
  return renderHook(() => useFreeCreditNotice({ planSlug, wallet }), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
}

describe('useFreeCreditNotice', () => {
  beforeEach(() => {
    getNotice.mockReset().mockResolvedValue({ charging: false, startDate: 0 });
  });

  it.each([
    ['pro', false],
    ['free', true],
  ])('asks nothing for plan %s, admin %s', (slug, admin) => {
    expect(run(slug, admin, false).result.current).toBeNull();
    expect(getNotice).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'never says charging is on while the switch is off (wallet metering %s)',
    async (metering) => {
      const { result } = run('free', false, metering);
      await waitFor(() => expect(result.current).toEqual({ charging: false, startDate: 0 }));
    },
  );
});
