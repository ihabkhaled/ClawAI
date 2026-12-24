/** How an adapter reads its input, which decides what "cut off" looks like. */
export enum ContentKind {
  PLAIN = 'PLAIN',
  MARKDOWN = 'MARKDOWN',
  JSON = 'JSON',
  CSV = 'CSV',
}
