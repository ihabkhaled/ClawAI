import type { MarkdownBlockKind } from '@/enums/markdown-block-kind.enum';

export type MarkdownTableLimits = {
  maxBodyRows: number;
  maxColumns: number;
  maxDocumentCost: number;
  maxNotices: number;
};

/** One note under a shortened table. `shownRows` and `shownColumns` are 0 when none was drawn. */
export type ShortenedTable = {
  shownRows: number;
  totalRows: number;
  shownColumns: number;
  totalColumns: number;
  /** The full table(s) this note offers: header and body lines without quote or list prefixes. */
  sources: string[];
};

export type ShortenedMarkdown = {
  /** The input itself (same string) when no table is over a limit. */
  markdown: string;
  tables: ShortenedTable[];
};

/** The note's words. `shortened` holds {shownRows} {totalRows} {shownColumns} {totalColumns}. */
export type ShortenedTableLabels = { shortened: string; hidden: string; download: string };

export type MarkdownContainer =
  { quote: true } | { quote: false; width: number; hasContent: boolean; isFootnote?: boolean };

export type MarkdownOpenBlock =
  | {
      kind:
        | MarkdownBlockKind.None
        | MarkdownBlockKind.Paragraph
        | MarkdownBlockKind.IndentedCode
        | MarkdownBlockKind.Table;
      /** A paragraph that so far holds link definitions only. */
      isDefinition?: boolean;
    }
  | { kind: MarkdownBlockKind.Fence; marker: string }
  | { kind: MarkdownBlockKind.Html; ends: readonly string[] | null };

export type MarkdownScanState = {
  containers: MarkdownContainer[];
  open: MarkdownOpenBlock;
  /** Lines still read as lazy after a table that ended by leaving its quote or list. */
  lazyLines: number;
};

/** Where reading stands inside one line: character position and screen column. */
export type MarkdownCursor = { position: number; column: number };

export type MarkdownIndent = { columns: number; position: number; column: number };

export type MarkdownLine = {
  /** Inside a fenced, indented or raw HTML block, where the parser can make no table. */
  isCode: boolean;
  /** Blank, or the start of a block that ends a table. */
  endsTable: boolean;
  /** A line that only continues a paragraph of a deeper container. */
  isLazy: boolean;
  /** The line opened or left a quote or list, so it cannot underline the line above. */
  movedContainers: boolean;
  /** A heading or a rule, which can never be a table header. */
  isHeading: boolean;
  /** Columns of indentation left after the container prefixes. */
  indent: number;
  /** The text after quote, list and footnote prefixes. */
  content: string;
  /** Index in the raw line where `content` starts, past its leading spaces. */
  contentStart: number;
};

export type MarkdownTableRow = { line: number; start: number; cells: number };

export type MarkdownOpenTable = {
  header: MarkdownTableRow;
  delimiter: MarkdownTableRow;
  rows: MarkdownTableRow[];
  /** The widest table this one could really be, so a row is never counted as too cheap. */
  columns: number;
};

export type MarkdownTableCutState = {
  /** Lines and line breaks, alternating, edited in place. */
  parts: string[];
  limits: Readonly<MarkdownTableLimits>;
  remainingCost: number;
  tables: ShortenedTable[];
  changed: boolean;
};

export type MarkdownTablePlan = {
  keptColumns: number;
  keptRows: number;
  isDrawn: boolean;
};

export type ShortenedTableNoticeProps = {
  table: ShortenedTable;
  labels: ShortenedTableLabels;
};

/** What the rehype plugin hangs on the element that replaces a placeholder. */
export type ShortenedTableNodeData = {
  shortenedTable?: ShortenedTable;
  shortenedLabels?: ShortenedTableLabels;
};

export type ShortenedTableHastNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  data?: ShortenedTableNodeData;
  children?: ShortenedTableHastNode[];
};

export type ShortenedTablePluginOptions = {
  tables: readonly ShortenedTable[];
  labels?: ShortenedTableLabels;
};

export type ShortenedTableSlotProps = React.JSX.IntrinsicElements['div'] & {
  node?: { data?: unknown };
};
