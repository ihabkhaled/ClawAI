/** The moments of a job's life that write an audit line. */
export enum DeepJobAuditEvent {
  START = 'start',
  CHARGE = 'charge',
  /** The owner's limit was raised, and paid for. */
  TOP_UP = 'top_up',
  REFUND = 'refund',
  FINISH = 'finish',
  /** An administrator took a job's public link down. */
  SHARE_TAKEDOWN = 'share_takedown',
}
