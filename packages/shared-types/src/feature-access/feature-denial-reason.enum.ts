/** Why `resolveFeatureAccess` refused. */
export enum FeatureDenialReason {
  ROLE = 'ROLE',
  PLAN_LOCKED = 'PLAN_LOCKED',
  PLAN_HIDDEN = 'PLAN_HIDDEN',
  PLATFORM_CLOSED = 'PLATFORM_CLOSED',
}
