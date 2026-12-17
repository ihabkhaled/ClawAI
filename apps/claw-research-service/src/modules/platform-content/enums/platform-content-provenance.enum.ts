/** Where a record's text came from: the live platform, an archived copy, or a search snippet. */
export enum PlatformContentProvenance {
  LIVE = 'live',
  ARCHIVED = 'archived',
  SNIPPET = 'snippet',
  /** Public content a paid collecting service read for us after our own server was refused (ADR-309). */
  VENDOR = 'vendor',
}
