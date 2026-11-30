/**
 * What the interface does with a product feature (ADR-242). The server is the gate; this only
 * decides what is drawn.
 */
export enum FeatureAccessStatus {
  /** Not decided yet: draw nothing that could flash and disappear. */
  LOADING = 'LOADING',
  ALLOWED = 'ALLOWED',
  /** The plan shows it with an upgrade offer. */
  LOCKED = 'LOCKED',
  /** No entry and no buttons. Content already made stays manageable. */
  HIDDEN = 'HIDDEN',
  /** Access could not be checked: stay usable, the server answers with a retry. */
  UNKNOWN = 'UNKNOWN',
}

/** What a feature's own page shows. */
export enum FeaturePageView {
  LOADING = 'LOADING',
  /** Hidden and nothing made there: the page is not available. */
  UNAVAILABLE = 'UNAVAILABLE',
  /** The page, with new work only when access allows it. */
  PAGE = 'PAGE',
}
