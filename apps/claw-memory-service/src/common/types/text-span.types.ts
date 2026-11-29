/** One match inside a text, as indexes: `text.slice(start, end)` is the matched part. */
export type TextSpan = {
  start: number;
  end: number;
};

/** Every match of one shape, left to right and never overlapping, found in linear time. */
export type TextSpanFinder = (text: string) => readonly TextSpan[];
