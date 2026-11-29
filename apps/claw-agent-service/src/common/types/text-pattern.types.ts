/**
 * Anything that answers "does this text contain the shape?": a non-global
 * RegExp, or a linear check written as `{ test: containsJwtShape }` where a
 * pattern would backtrack.
 */
export type TextPattern = {
  readonly test: (text: string) => boolean;
};
