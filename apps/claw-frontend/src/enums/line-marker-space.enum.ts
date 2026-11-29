/** What a markdown line marker (`- item`, `> quote`) needs right after it. */
export enum LineMarkerSpace {
  /** At least one space, and every space that follows it (a regex `\s+`). */
  REQUIRED_RUN = 'REQUIRED_RUN',
  /** At most one space, which is taken when there (a regex `\s?`). */
  OPTIONAL_ONE = 'OPTIONAL_ONE',
}
