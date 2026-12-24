/** A day as written. `isOpen`: day and month may be the other way round (`03/02/2024`). */
export type WrittenDay = {
  year: number;
  month: number;
  day: number;
  isOpen: boolean;
  /** Milliseconds since midnight. */
  clock: number;
};
