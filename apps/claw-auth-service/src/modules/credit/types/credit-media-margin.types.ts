/** What decides whether a call carries the media margin: the surface, or a counted picture, song or video second. */
export type MediaMarginCall = {
  surface?: string | null;
  imageUnits?: number;
  videoSeconds?: number;
  /** Counted, not margin-bearing: carried so a token call can be told from a unit call. */
  audioSeconds?: number;
  ttsCharacters?: number;
};
