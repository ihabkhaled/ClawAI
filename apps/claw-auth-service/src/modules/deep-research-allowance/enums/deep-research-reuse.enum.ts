/** Why an existing admission row could not be taken over for a new decision. */
export enum DeepResearchReuseBlock {
  /** Another caller is deciding it right now: wait for them. */
  BUSY = 'BUSY',
  /** Another caller took it over first: look again. */
  LOST = 'LOST',
}
