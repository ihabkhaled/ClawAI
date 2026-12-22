/** What a message about a link or a file asks for (ADR-315). */
export enum LinkFileTurnAction {
  DELIVER = 'DELIVER',
  /** Two readings would give different files: one short question, no file yet. */
  ASK = 'ASK',
  NONE = 'NONE',
}
