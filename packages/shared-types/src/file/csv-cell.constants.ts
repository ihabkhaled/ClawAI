/** Spreadsheets run a cell that starts like this as a formula. */
export const SPREADSHEET_FORMULA_START = /^[=+\-@\t\r\n]/u;

/** What nobody sees at the start of a cell: direction marks, zero-width and control characters. */
export const LEADING_HIDDEN_CHARACTERS =
  /^(?:\p{Default_Ignorable_Code_Point}|\p{Cf}|(?![\t\r\n])\p{Cc})+/u;

/**
 * What starts like a formula and cannot do anything: `-5`, `-1.234,56`, a phone number, a dash. No
 * letter (but the e of `-1.5e-7`), so no function or program name, and no second sum.
 */
// oxlint-disable-next-line security/detect-unsafe-regex -- one class repeated, then one optional tail
export const HARMLESS_CSV_CELL = /^[+-][\p{Nd}\s.,()%/'\u066B\u066C-]*(?:e[+-]?\d+)?$/iu;
