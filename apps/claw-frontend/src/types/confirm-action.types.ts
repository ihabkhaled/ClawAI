import type { ConfirmDialogProps } from './component.types';

export type ConfirmActionCopy = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
};

export type UseConfirmActionReturn = {
  /** Opens the question; nothing is sent until the confirm button is pressed. */
  request: (id: string) => void;
  confirmDialogProps: ConfirmDialogProps;
};
