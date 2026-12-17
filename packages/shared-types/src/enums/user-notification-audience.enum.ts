/** Who a notification request is for when it is not one named user. */
export enum UserNotificationAudience {
  /** Every active administrator: auth-service looks them up, the sender names no one. */
  ADMINS = 'ADMINS',
}
