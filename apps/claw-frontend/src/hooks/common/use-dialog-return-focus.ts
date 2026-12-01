import { useCallback, useRef } from 'react';

import type { DialogFocusHandlers } from '@/types/dialog-focus.types';

/**
 * Sends focus back to whatever had it when a dialog opened (WCAG 2.4.3). Radix only remembers a
 * `DialogTrigger`; a dialog opened by state would otherwise leave a keyboard user on <body>.
 * A caller that handles the close itself (`preventDefault`) keeps the last word, and an opener that
 * has left the page falls back to Radix.
 */
export function useDialogReturnFocus({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: DialogFocusHandlers): Required<DialogFocusHandlers> {
  const openerRef = useRef<HTMLElement | null>(null);

  const handleOpen = useCallback(
    (event: Event): void => {
      // Runs before focus moves into the dialog, so this is still the opener.
      const active = document.activeElement;
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      onOpenAutoFocus?.(event);
    },
    [onOpenAutoFocus],
  );

  const handleClose = useCallback(
    (event: Event): void => {
      onCloseAutoFocus?.(event);
      const opener = openerRef.current;
      if (!event.defaultPrevented && opener?.isConnected === true) {
        event.preventDefault();
        opener.focus();
      }
    },
    [onCloseAutoFocus],
  );

  return { onOpenAutoFocus: handleOpen, onCloseAutoFocus: handleClose };
}
