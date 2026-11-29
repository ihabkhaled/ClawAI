/** The leaf block still open while the table scan walks a markdown document line by line. */
export enum MarkdownBlockKind {
  None = 'NONE',
  Paragraph = 'PARAGRAPH',
  IndentedCode = 'INDENTED_CODE',
  Table = 'TABLE',
  Fence = 'FENCE',
  Html = 'HTML',
}
