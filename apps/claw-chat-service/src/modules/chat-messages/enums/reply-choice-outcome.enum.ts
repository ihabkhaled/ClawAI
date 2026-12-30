export enum ReplyChoiceOutcome {
  STORED = 'STORED',
  /** No such message in this thread. */
  NOT_FOUND = 'NOT_FOUND',
  /** Not a finished answer of a comparison with at least two lanes. */
  NOT_PICKABLE = 'NOT_PICKABLE',
  /** A later message already read the earlier choice. */
  CLOSED = 'CLOSED',
}
