/** One worksheet of an exported workbook (F3b, ADR-108). */
export type SheetSpec = {
  name: string;
  rows: string[][];
  /** The first row is a header: bold, frozen and filterable. */
  hasHeader: boolean;
  rtl: boolean;
};

/** One slide of an exported deck. */
export type SlideSpec = {
  title: string;
  /** Paragraphs and list items, in order. */
  lines: SlideLine[];
  table: string[][] | null;
  code: string | null;
  rtl: boolean;
};

/** A run of lines, or a table or code block. */
export type SlidePart = SlideLine[] | Pick<SlideSpec, 'table' | 'code' | 'rtl'>;

export type SlideLine = {
  text: string;
  /** A list depth; 0 is a plain paragraph. */
  level: number;
  bold: boolean;
  rtl: boolean;
  /** The item's number in an ordered list, else null. */
  number: number | null;
  /** A further line of the paragraph before it, with no bullet of its own. */
  continues: boolean;
};

/** One file inside a zip bundle. */
export type BundleFile = { path: string; content: string };
