/** What the last probe of a catalogue source found. Mirrors research-service `ResearchProbeVerdict`. */
export enum ResearchCatalogVerdict {
  READ_LIVE = 'READ_LIVE',
  READ_FEED = 'READ_FEED',
  READ_API = 'READ_API',
  READ_VENDOR = 'READ_VENDOR',
  METADATA_ONLY = 'METADATA_ONLY',
  ARCHIVED = 'ARCHIVED',
  SNIPPET_ONLY = 'SNIPPET_ONLY',
  BLOCKED = 'BLOCKED',
  DEAD = 'DEAD',
}
