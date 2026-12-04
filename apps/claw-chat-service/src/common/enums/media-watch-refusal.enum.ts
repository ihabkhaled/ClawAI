/** Why a platform video that should have been watched was not downloaded. Shown to the user as a translated sentence. */
export enum MediaWatchRefusal {
  /** The plan has video off (`maxVideoSeconds` = 0). */
  PLAN_DISABLED = 'PLAN_DISABLED',
  /** Longer than the plan, or the platform-wide video cap, allows. */
  PLAN_TOO_LONG = 'PLAN_TOO_LONG',
  /** The plan could not be read, so nothing paid is started. */
  PLAN_UNKNOWN = 'PLAN_UNKNOWN',
  /** A local-only or privacy-first turn: nothing is downloaded for a cloud transcriber. */
  LOCAL_ONLY = 'LOCAL_ONLY',
}
