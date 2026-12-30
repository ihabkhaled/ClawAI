/** What became of an approval to add money to a paused job. */
export enum DeepJobApprovalResult {
  /** Written down: auth-service is asked next. */
  ACCEPTED = 'ACCEPTED',
  /** The pause was already decided another way, or its time is over. */
  DECIDED = 'DECIDED',
  /** The platform's own monthly limit leaves no room for it. */
  NO_ROOM = 'NO_ROOM',
}
