import { renderHook, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Direction } from '@/enums/direction.enum';
import { Locale } from '@/enums/locale.enum';
import { useAdminCreditPage } from '@/hooks/credit/use-admin-credit-page';

const lookup = vi.fn();
const adjust = vi.fn();
const buildRequest = vi.fn();
const reset = vi.fn();
const formState = { userId: '  user-1  ', amountMajor: '5', reason: 'goodwill credit' };

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: Locale.EN, dir: Direction.LTR }),
}));
vi.mock('@/hooks/credit/use-admin-credit-wallet', () => ({
  useAdminCreditWallet: () => ({ lookup, adjust }),
}));
vi.mock('@/hooks/credit/use-credit-adjustment-form', () => ({
  useCreditAdjustmentForm: () => ({ state: formState, buildRequest, reset }),
}));

describe('useAdminCreditPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('looks up and adjusts the same trimmed user, then clears the form once it succeeds', () => {
    const request = { amountMicroUsd: 5_000_000, reason: 'goodwill credit' };
    buildRequest.mockReturnValue(request);
    const { result } = renderHook(() => useAdminCreditPage());

    act(() => result.current.submitAdjustment());

    expect(lookup).toHaveBeenCalledWith('user-1');
    expect(adjust).toHaveBeenCalledWith('user-1', request, reset);
  });

  it('keeps the typed values until the server accepts the adjustment', () => {
    buildRequest.mockReturnValue({ amountMicroUsd: 1, reason: 'goodwill credit' });
    const { result } = renderHook(() => useAdminCreditPage());

    act(() => result.current.submitAdjustment());

    expect(reset).not.toHaveBeenCalled();
  });

  it('does nothing while the form is invalid', () => {
    buildRequest.mockReturnValue(null);
    const { result } = renderHook(() => useAdminCreditPage());

    act(() => result.current.submitAdjustment());

    expect(lookup).not.toHaveBeenCalled();
    expect(adjust).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });
});
