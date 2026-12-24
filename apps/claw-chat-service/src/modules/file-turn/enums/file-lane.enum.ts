/** Who does one output format of a request. */
export enum FileLane {
  /** file-service's transform broker: the convert worker does it. */
  TRANSFORM = 'TRANSFORM',
  /** The link step (ADR-315): file-service fetches, reads and lays the text out. */
  DELIVER = 'DELIVER',
  /** file-generation-service lays out text that already exists, or a stored file's text. */
  RENDER = 'RENDER',
  /** A writer model has to write the content first. */
  WRITE = 'WRITE',
  /** The same file is the answer. */
  SAME = 'SAME',
  NONE = 'NONE',
}
