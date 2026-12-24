/**
 * Ref for a result that replaces the buttons that asked for it: the focus those buttons had goes to the result, so a
 * keyboard or screen-reader user is not thrown to the top of the page. Focus the user already moved is left alone.
 */
export function focusWhenShown(node: HTMLElement | null): void {
  const active = document.activeElement;
  if (node !== null && (active === null || active === document.body)) {
    node.focus();
  }
}
