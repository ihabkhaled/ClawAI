/** What file-service must do to turn a source into the asked format (ADR-315). */
export enum LinkFileStep {
  /** The source already is what was asked for. */
  KEEP = 'KEEP',
  IMAGE = 'IMAGE',
  TEXT = 'TEXT',
  RENDER = 'RENDER',
  ZIP = 'ZIP',
  NONE = 'NONE',
}
