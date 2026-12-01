/** The two focus moments of a dialog, as Radix names them. */
export type DialogFocusHandlers = {
  onOpenAutoFocus?: ((event: Event) => void) | undefined;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
};
