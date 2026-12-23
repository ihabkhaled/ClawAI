/** `errorParams.reason` where one error code covers several situations. */
export enum TransformReason {
  /** The account may not use files at all. */
  FILES_NOT_ALLOWED = 'files_not_allowed',
  /** auth-service did not answer, so nothing was started. */
  PERMISSIONS_UNREAD = 'permissions_unread',
  /** Every place of the service, or of this user, is taken. */
  SERVICE_FULL = 'service_full',
  USER_FULL = 'user_full',
  /** The same request is being worked on by an earlier delivery. */
  ALREADY_RUNNING = 'already_running',
  /** The same request was finished, and its answer is no longer kept. */
  ALREADY_FINISHED = 'already_finished',
}
