import { useCallback, useRef } from 'react';

import type { UseMenuActionReturn } from '@/types/menu-action.types';

/**
 * For a dropdown item that opens a dialog. Run from `onSelect` directly, the dialog opens while the
 * menu is still mounted and remembers the vanishing item as its opener, so closing it drops focus on
 * <body> (WCAG 2.4.3). Here the menu closes first, focus goes to its trigger, then the action runs.
 */
export function useMenuAction(): UseMenuActionReturn {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const pendingRef = useRef<(() => void) | null>(null);

  const runAfterClose = useCallback((action: () => void): void => {
    pendingRef.current = action;
  }, []);

  const onCloseAutoFocus = useCallback((event: Event): void => {
    const action = pendingRef.current;
    if (action === null) {
      return;
    }
    pendingRef.current = null;
    event.preventDefault();
    triggerRef.current?.focus();
    action();
  }, []);

  return { triggerRef, runAfterClose, onCloseAutoFocus };
}
