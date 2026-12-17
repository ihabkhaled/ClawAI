/** The moments of a job's life that write an audit line. */
export enum DeepJobAuditEvent {
  START = 'start',
  CHARGE = 'charge',
  REFUND = 'refund',
  FINISH = 'finish',
}
