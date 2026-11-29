/** A JSON value a stage may store in a unit's input or result. No BigInt, Date or undefined. */
export type HighlightJsonValue =
  string | number | boolean | null | HighlightJsonValue[] | { [key: string]: HighlightJsonValue };
