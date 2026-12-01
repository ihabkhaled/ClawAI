/** Machine codes carried in the message of history, enhance, deletion and admin errors. */
export enum LiveHistoryErrorCode {
  SESSION_NOT_FOUND = 'LIVE_SESSION_NOT_FOUND',
  EVENT_NOT_FOUND = 'LIVE_EVENT_NOT_FOUND',
  RUN_NOT_FOUND = 'LIVE_RUN_NOT_FOUND',
  SESSION_ACTIVE = 'LIVE_SESSION_ACTIVE',
  INVALID_CURSOR = 'LIVE_INVALID_CURSOR',
  MODEL_NOT_PRICED = 'MODEL_NOT_PRICED',
  ENHANCE_FAILED = 'LIVE_ENHANCE_FAILED',
  PDF_EXPORT_UNAVAILABLE = 'LIVE_PDF_EXPORT_UNAVAILABLE',
  POLICY_VERSION_NOT_FOUND = 'LIVE_POLICY_VERSION_NOT_FOUND',
  POLICY_INVALID = 'LIVE_POLICY_INVALID',
  POLICY_CONFLICT = 'LIVE_POLICY_CONFLICT',
  /** A saved model chain entry names a request style its connector does not take. */
  POLICY_MODEL_STYLE_MISMATCH = 'LIVE_POLICY_MODEL_STYLE_MISMATCH',
  /** A new or changed chain entry the model catalog does not offer, or no platform client dials. */
  POLICY_MODEL_UNKNOWN = 'LIVE_POLICY_MODEL_UNKNOWN',
  /** A new or changed entry of the frame chain that the catalog does not list as reading images. */
  POLICY_MODEL_NOT_VISION = 'LIVE_POLICY_MODEL_NOT_VISION',
  /** The catalog could not be read, so a new or changed chain entry was not accepted (503). */
  POLICY_CATALOG_UNAVAILABLE = 'LIVE_POLICY_CATALOG_UNAVAILABLE',
}
