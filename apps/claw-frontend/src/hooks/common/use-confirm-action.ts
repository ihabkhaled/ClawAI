import { useCallback, useState } from 'react';

import type { ConfirmActionCopy, UseConfirmActionReturn } from '@/types/confirm-action.types';

/** Puts a confirm dialog in front of a destructive action that takes one id. */
export function useConfirmAction(
  run: (id: string) => void,
  copyFor: (id: string) => ConfirmActionCopy,
): UseConfirmActionReturn {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const copy =
    pendingId === null
      ? { title: '', description: '', confirmLabel: '', cancelLabel: '' }
      : copyFor(pendingId);

  const request = useCallback((id: string): void => setPendingId(id), []);

  return {
    request,
    confirmDialogProps: {
      ...copy,
      open: pendingId !== null,
      onOpenChange: (open) => {
        if (!open) {
          setPendingId(null);
        }
      },
      onConfirm: () => {
        if (pendingId !== null) {
          run(pendingId);
        }
        setPendingId(null);
      },
    },
  };
}
