/** Markdown built up to a limit; `cut` when some of the source was left out. */
export type BoundedMarkdown = { markdown: string; cut: boolean };
