/** A fenced-code line: up to 3 spaces, 3+ backticks or tildes, then an optional info string. */
export const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/u;

/** The start of a JSON value, as opposed to Markdown such as "[1] a reference" or "{placeholder}". */
export const JSON_OPENING = /^\s*(?:\{\s*(?:["}]|$)|\[\s*(?:[[{"\]]|$|-?\d+\s*(?:,|$)))/u;

/** csv-parse's code for a file that ends inside a quoted field. */
export const CSV_QUOTE_NOT_CLOSED = 'CSV_QUOTE_NOT_CLOSED';
