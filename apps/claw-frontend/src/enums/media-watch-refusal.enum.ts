/** Why chat did not download a linked video to watch it. Mirrors chat-service's MediaWatchRefusal. */
export enum MediaWatchRefusal {
  PLAN_DISABLED = 'PLAN_DISABLED',
  PLAN_TOO_LONG = 'PLAN_TOO_LONG',
  PLAN_UNKNOWN = 'PLAN_UNKNOWN',
  LOCAL_ONLY = 'LOCAL_ONLY',
}
