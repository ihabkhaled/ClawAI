/**
 * Where a block sits while it is rendered to Word (F3, ADR-107).
 *
 * docx 9.7 ships a single bundled declaration file, so the library's own types
 * are used directly. The hand-written API contract this file used to hold was
 * needed only while docx re-exported through extensionless paths.
 */
export type DocxBlockContext = {
  /** -1 outside a list; 0 for a top-level list item, 1 for nested, … */
  listLevel: number;
  /** The number or bullet to draw; null for the later paragraphs of an item, which have none. */
  marker: DocxListMarker | null;
  quote: boolean;
  /** The document's direction, for blocks that hold no letters. */
  rtl: boolean;
};

export type DocxListMarker = {
  ordered: boolean;
  /** The list's first number. */
  start: number;
  /** Numbering instance, so every ordered list counts on its own. */
  instance: number;
};

/** What the blocks of one document share while they are rendered. */
export type DocxNumbering = {
  nextInstance: number;
  /** The first numbers in use; each needs its own numbering definition. */
  starts: Set<number>;
};
