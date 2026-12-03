import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { usePairDevicePage } from '@/hooks/agent/use-pair-device-page';

const mockSearch = vi.hoisted(() => ({ value: '' }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(mockSearch.value),
}));

vi.mock('@/hooks/agent/use-pairing-mutations', () => ({
  useApproveDeviceCode: () => ({
    status: 'idle',
    error: null,
    data: undefined,
    mutateAsync: vi.fn(),
  }),
  useDenyDeviceCode: () => ({ status: 'idle', mutateAsync: vi.fn() }),
}));

describe('usePairDevicePage', () => {
  beforeEach(() => {
    mockSearch.value = '';
  });

  it('reads a well-formed code, cleaned of case and spaces', () => {
    mockSearch.value = 'code=%20ab12-cd34%20';
    expect(renderHook(() => usePairDevicePage()).result.current.pairingCode).toBe('AB12-CD34');
  });

  it.each([
    [''],
    ['code='],
    [`code=${encodeURIComponent('\u202EABCD-EFGH')}`],
    [`code=${'A'.repeat(4000)}`],
    [`code=${encodeURIComponent('ABCD-EFGH ABCD-EFGH')}`],
    [`code=${encodeURIComponent('<img src=x onerror=1>')}`],
  ])('treats %s as no code (the expired state)', (query) => {
    mockSearch.value = query;
    expect(renderHook(() => usePairDevicePage()).result.current.pairingCode).toBeNull();
  });
});
