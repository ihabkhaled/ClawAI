/** Where a platform page's text came from (ADR-275). Mirrors chat-service's PlatformContentProvenance. */
export enum PlatformContentProvenance {
  LIVE = 'live',
  ARCHIVED = 'archived',
  SNIPPET = 'snippet',
}
