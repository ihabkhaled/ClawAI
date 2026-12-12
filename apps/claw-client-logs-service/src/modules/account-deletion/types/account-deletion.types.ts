/** What one batch handled: the user's own logs, and the signed-out logs of the same browser sessions. */
export type ClientLogBatchResult = {
  userLogs: number;
  sessionLogs: number;
};
