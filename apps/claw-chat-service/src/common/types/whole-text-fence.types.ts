/**
 * A text that is one fenced code block from its first character to its last,
 * split into the tag after the opening backticks and the body inside.
 */
export type WholeTextFence = {
  /** `[A-Za-z0-9_-]*` right after the opening fence, as written (may be empty). */
  language: string;
  /** Everything after the tag and one optional line break, up to the whitespace before the closing fence. */
  body: string;
};
