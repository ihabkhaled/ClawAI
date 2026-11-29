// Character classes for the linear Markdown-to-search-text helpers in
// ../utilities (markdown-link-unwrap, blockquote-marker, angle-tag). Each one
// mirrors what the regular expression it replaced matched.

// What `^` with the `m` flag treats as the end of a line.
export const FEEDBACK_LINE_TERMINATORS = '\n\r\u2028\u2029';

// One character of JavaScript's `\s`. Tested one character at a time, so it can
// never backtrack; it is the engine's own definition, not a copied list.
export const FEEDBACK_WHITESPACE_CHARACTER = /\s/;
