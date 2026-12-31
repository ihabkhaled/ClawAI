/** The moments of a job's life that write an audit line. */
export enum DeepJobAuditEvent {
  START = 'start',
  CHARGE = 'charge',
  /** The owner's limit was raised, and paid for. */
  TOP_UP = 'top_up',
  REFUND = 'refund',
  /** The job stopped searching and waits: at its limit, or because its owner asked. */
  PAUSE = 'pause',
  /** The owner resumed their own pause. */
  RESUME = 'resume',
  /** The owner resumed their own pause with a new focus. */
  REDIRECT = 'redirect',
  FINISH = 'finish',
  /** An administrator took a job's public link down. */
  SHARE_TAKEDOWN = 'share_takedown',
}
