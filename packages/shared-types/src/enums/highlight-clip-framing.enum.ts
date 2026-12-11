/** How a re-cut clip fits the source picture into its shape. */
export enum HighlightClipFraming {
  /** The whole picture, over a blurred copy of itself. */
  FIT = 'FIT',
  /** The shape is filled and the sides are cut off, keeping the busiest part of the picture centred. */
  FILL = 'FILL',
}
