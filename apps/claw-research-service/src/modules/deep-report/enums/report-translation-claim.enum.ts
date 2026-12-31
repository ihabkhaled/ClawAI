/** What happened when an attempt asked to translate one version of a report into one language. */
export enum ReportTranslationClaim {
  CLAIMED = 'CLAIMED',
  READY = 'READY',
  PENDING = 'PENDING',
  USER_LIMIT = 'USER_LIMIT',
  DAILY_LIMIT = 'DAILY_LIMIT',
  GONE = 'GONE',
}
