import { useState } from 'react';

import type { AdminFeedbackRow, AdminFeedbackSelection } from '@/types/feedback-props.types';

// Only rows on screen count as selected, so a filter, search or page change can
// never leave a hidden ticket inside the next bulk change.
export function useAdminFeedbackSelection(items: AdminFeedbackRow[]): AdminFeedbackSelection {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const selectedIds = items.filter((item) => picked.has(item.id)).map((item) => item.id);
  const allSelected = items.length > 0 && selectedIds.length === items.length;

  return {
    selectedIds,
    allSelected,
    toggle: (id: string): void => {
      const next = new Set(selectedIds);
      if (!next.delete(id)) {
        next.add(id);
      }
      setPicked(next);
    },
    toggleAll: (): void => setPicked(new Set(allSelected ? [] : items.map((item) => item.id))),
    clear: (): void => setPicked(new Set()),
  };
}
