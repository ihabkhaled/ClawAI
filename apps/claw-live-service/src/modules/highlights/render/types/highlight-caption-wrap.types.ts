/** A piece of a caption that a line may break before. */
export type HighlightCaptionToken = {
  text: string;
  /** A space joins it to the previous piece when both are on one line. */
  spaceBefore: boolean;
};
