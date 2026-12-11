/** How the source picture is placed into the output frame. */
export enum HighlightRenderLayout {
  /** The source already has the output shape: scale, with padding for a rounding difference. */
  PASSTHROUGH = 'PASSTHROUGH',
  /** The whole picture over a blurred, cropped copy of itself. Nothing of the source is lost. */
  FIT_BLUR = 'FIT_BLUR',
  /** The picture fills the frame: scaled up and cut around where the action is. */
  CROP = 'CROP',
}
