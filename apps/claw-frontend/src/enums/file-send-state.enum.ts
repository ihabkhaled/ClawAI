/** What the server knows about the send one chat message asked for. */
export enum FileSendState {
  SENDING = 'SENDING',
  SENT = 'SENT',
  /** No answer in time: it may have arrived. */
  UNCERTAIN = 'UNCERTAIN',
}
