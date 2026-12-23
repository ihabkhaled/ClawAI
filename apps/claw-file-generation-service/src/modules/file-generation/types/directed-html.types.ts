import type { MarkdownToken } from './markdown-document.types';

/** An HTML block that is still open, with the text read in it so far. */
export type OpenHtmlBlock = {
  token: MarkdownToken;
  /** The text of its header cells, when it is a table. */
  header: string;
  text: string;
};
