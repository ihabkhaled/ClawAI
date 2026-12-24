/** What a call looks like for the question "does it use tokens the rate card cannot price". */
export type TokenCallShape = {
  surface?: string | null;
  /** Prompt, output (asked or measured) and audio tokens together. */
  tokens: number;
  imageUnits?: number;
  audioSeconds?: number;
  ttsCharacters?: number;
  videoSeconds?: number;
};
