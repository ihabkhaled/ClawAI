/** An archive's link paths, keyed by a rolling hash so an entry's ancestors are tested in one pass. */
export type LinkPathIndex = {
  /** The hash base, drawn at random for each archive. */
  base: number;
  /** Link paths by hash. A hit is always confirmed by comparing the text. */
  byHash: ReadonlyMap<number, readonly string[]>;
};
