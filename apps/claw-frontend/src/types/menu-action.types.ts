import type { RefObject } from 'react';

export type UseMenuActionReturn = {
  /** Put on the menu's trigger button. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** Call from a menu item's `onSelect`: the action runs once the menu has closed. */
  runAfterClose: (action: () => void) => void;
  /** Put on the menu content's `onCloseAutoFocus`. */
  onCloseAutoFocus: (event: Event) => void;
};
