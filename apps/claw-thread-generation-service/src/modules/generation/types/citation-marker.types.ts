/** A run of a text, from `start` up to (not including) `end`, in UTF-16 indexes. */
export type TextRange = {
  start: number;
  end: number;
};

/** One citation marker in a draft: where it sits and the ids text between its brackets. */
export type CitationMarkerMatch = TextRange & {
  /** What the marker regex captured as its first group. */
  body: string;
};
