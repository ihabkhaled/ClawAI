/** What a finished RENDER unit made. */
export enum HighlightRenderResultKind {
  RENDERED = 'RENDERED',
  /** The clip was removed, so nothing was rendered, stored or charged. */
  SKIPPED = 'SKIPPED',
}
