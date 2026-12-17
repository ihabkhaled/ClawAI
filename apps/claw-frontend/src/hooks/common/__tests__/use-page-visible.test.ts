import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { usePageVisible } from '@/hooks/common/use-page-visible';
import { readPageVisibleOnServer } from '@/utilities/page-visibility.utility';

const setVisibility = (state: 'visible' | 'hidden'): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('usePageVisible', () => {
  afterEach(() => setVisibility('visible'));

  it('follows the tab being hidden and shown again', () => {
    const { result } = renderHook(() => usePageVisible());
    expect(result.current).toBe(true);
    act(() => setVisibility('hidden'));
    expect(result.current).toBe(false);
    act(() => setVisibility('visible'));
    expect(result.current).toBe(true);
  });

  it('counts as visible on the server so the first render matches', () => {
    expect(readPageVisibleOnServer()).toBe(true);
  });
});
