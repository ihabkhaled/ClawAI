/** The steps of sending a file from a chat: ask, show where it goes, then send. */
export enum FileSendStep {
  ASK = 'ASK',
  CONFIRM = 'CONFIRM',
  SENT = 'SENT',
  CANCELLED = 'CANCELLED',
}
