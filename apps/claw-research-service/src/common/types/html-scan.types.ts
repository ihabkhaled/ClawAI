/** `<name ...>` from its `<` to the first `>` after it. */
export type HtmlOpenTag = { name: string; start: number; end: number; tag: string };

/** An opening tag, its matching closing tag, and what sits between them. */
export type HtmlBlock = {
  name: string;
  start: number;
  end: number;
  openTag: string;
  inner: string;
};

/** Where a closing tag sits. */
export type HtmlSpan = { start: number; end: number };
