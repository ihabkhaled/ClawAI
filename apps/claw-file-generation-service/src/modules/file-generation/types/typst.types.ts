/** Where a block stands on a PDF page while it is written. */
export type TypstContext = {
  /** The reading direction around the block. */
  rtl: boolean;
  /** Points between the page's margins. */
  pageWidth: number;
  /** Letters that fit on one line. */
  letters: number;
};
