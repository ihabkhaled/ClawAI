/** The stable `code` of a refused request for new work. */
export enum FeatureAccessErrorCode {
  /** 403. The role does not grant the feature. */
  FEATURE_NOT_PERMITTED = 'FEATURE_NOT_PERMITTED',
  /** 403. The role grants it; the plan does not include it. */
  FEATURE_NOT_IN_PLAN = 'FEATURE_NOT_IN_PLAN',
  /** 403. The platform switch is off for everyone, administrators included. */
  FEATURE_PLATFORM_CLOSED = 'FEATURE_PLATFORM_CLOSED',
  /** 503. Access could not be checked. Never answer 403 or assume the default plan. */
  FEATURE_ACCESS_UNAVAILABLE = 'FEATURE_ACCESS_UNAVAILABLE',
}
