export enum FileTurnOutcomeKind {
  /** Not this step's turn: the normal pipeline answers. */
  NONE = 'NONE',
  /** The whole answer, written by the platform. */
  REPLY = 'REPLY',
  /** A writer model has to run, as `FileWork` says. */
  WORK = 'WORK',
}
