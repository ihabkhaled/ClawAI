/** Where a Highlight job's video came from (ADR-254). A job without the field is a LINK. */
export enum HighlightSourceKind {
  /** A pasted link, downloaded by the worker through the egress guard. */
  LINK = 'LINK',
  /** A video file the user uploaded: no file name is ever stored, shown or sent anywhere. */
  UPLOAD = 'UPLOAD',
}
