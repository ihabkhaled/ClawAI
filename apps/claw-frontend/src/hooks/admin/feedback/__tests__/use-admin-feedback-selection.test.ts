import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useAdminFeedbackSelection } from '@/hooks/admin/feedback/use-admin-feedback-selection';
import type { AdminFeedbackRow } from '@/types/feedback-props.types';

const rows = (...ids: string[]): AdminFeedbackRow[] =>
  ids.map((id) => ({ id }) as AdminFeedbackRow);

describe('useAdminFeedbackSelection', () => {
  it('selects the page, toggles one off and clears', () => {
    const page = rows('a', 'b');
    const { result } = renderHook(() => useAdminFeedbackSelection(page));

    act(() => result.current.toggleAll());
    expect(result.current.selectedIds).toEqual(['a', 'b']);
    expect(result.current.allSelected).toBe(true);

    act(() => result.current.toggle('a'));
    expect(result.current.selectedIds).toEqual(['b']);

    act(() => result.current.clear());
    expect(result.current.selectedIds).toEqual([]);
  });

  it('drops a row from the selection once it is no longer on screen', () => {
    const { result, rerender } = renderHook(({ items }) => useAdminFeedbackSelection(items), {
      initialProps: { items: rows('a', 'b') },
    });
    act(() => result.current.toggleAll());

    rerender({ items: rows('c') });

    expect(result.current.selectedIds).toEqual([]);
    expect(result.current.allSelected).toBe(false);
  });
});
