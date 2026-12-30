/** The lines of one price kind, micro-USD: at or above `ultraFrom` ULTRA, at or above `premiumFrom` PREMIUM. */
export type DearClassEdges = { premiumFrom: number; ultraFrom: number };

/** Token lines are micro-USD per million tokens; per-unit lines are micro-USD per picture, second or character. */
export type AccessClassEdges = {
  tokens: DearClassEdges & { standardFrom: number };
  image: DearClassEdges;
  video: DearClassEdges;
  audio: DearClassEdges;
  speech: DearClassEdges;
};
