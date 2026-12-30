/**
 * A block still being written that grows past this is shown as plain text until it ends. Re-parsing
 * it on every delta would let one long hostile block freeze the reader's tab.
 */
// invariant(security): a parser budget against hostile model output freezing the tab; an operator raising it would reopen that
export const LIVE_ANSWER_TAIL_MARKDOWN_MAX_CHARS = 20000;

/** A code fence opener or closer: three or more backticks or tildes at the start. */
export const LIVE_MARKDOWN_FENCE_PATTERN = /^(`{3,}|~{3,})/;

/** A list marker before the content of a line, so a fence inside a list item is still seen. */
export const LIVE_MARKDOWN_LIST_MARKER_PATTERN = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;

/** A line that is, or may still turn into, the next item of a list. */
export const LIVE_MARKDOWN_LIST_CONTINUATION_PATTERN =
  /^(?:[-*+](?:[ \t]|$)|\d{1,9}(?:[.)](?:[ \t]|$)|$))/;

/** The blinking cursor after the last block of a streaming answer. */
export const LIVE_ANSWER_CURSOR_CLASSES =
  "[&>*:last-child]:after:ms-0.5 [&>*:last-child]:after:inline-block [&>*:last-child]:after:h-4 [&>*:last-child]:after:w-0.5 [&>*:last-child]:after:animate-pulse [&>*:last-child]:after:bg-sky-500 [&>*:last-child]:after:align-text-bottom [&>*:last-child]:after:content-['']";
