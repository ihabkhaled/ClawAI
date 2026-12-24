/** Names shared with `FileErrorCode` mean the same thing; the rest are delivery's own. */
export enum DeliveryErrorCode {
  CHANNEL_DISABLED = 'ENGINE_UNAVAILABLE',
  SOURCE_MISSING = 'SOURCE_MISSING',
  LIMIT_EXCEEDED = 'LIMIT_EXCEEDED',
  RATE_LIMITED = 'PLAN_LIMIT',
  SCAN_REFUSED = 'SCAN_REFUSED',
  SCANNER_UNAVAILABLE = 'SCANNER_UNAVAILABLE',
  CONFIRMATION_EXPIRED = 'EXPIRED',
  NO_EMAIL_ADDRESS = 'DELIVERY_NO_EMAIL_ADDRESS',
  EMAIL_UNAVAILABLE = 'DELIVERY_EMAIL_UNAVAILABLE',
  DRIVE_NOT_CONNECTED = 'DELIVERY_DRIVE_NOT_CONNECTED',
  SEND_FAILED = 'STORAGE_FAILED',
  /** No answer in time: the file may have arrived. Never told as a plain failure, or the user sends it twice. */
  UNCERTAIN = 'DELIVERY_UNCERTAIN',
}
