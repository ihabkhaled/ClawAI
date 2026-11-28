/**
 * The SystemSetting keys the admin "Abuse protection" page edits (ADR-233). Values are the exact
 * keys auth-service reads (`modules/abuse-defense/constants/abuse-defense.constants.ts`).
 */
export enum AbuseSettingKey {
  AUTO_SUSPEND_ENABLED = 'security.abuse.autoSuspendEnabled',
  WINDOW_MINUTES = 'security.abuse.windowMinutes',
  RATE_LIMIT_TRIPS = 'security.abuse.rateLimitTrips',
  FORBIDDEN_PROBES = 'security.abuse.forbiddenProbes',
  SSRF_REFUSALS = 'security.abuse.ssrfRefusals',
  FIRST_SUSPENSION_MINUTES = 'security.abuse.firstSuspensionMinutes',
  SECOND_SUSPENSION_MINUTES = 'security.abuse.secondSuspensionMinutes',
  THIRD_SUSPENSION_MINUTES = 'security.abuse.thirdSuspensionMinutes',
  ESCALATION_WINDOW_DAYS = 'security.abuse.escalationWindowDays',
  SIGNAL_RETENTION_DAYS = 'security.abuse.signalRetentionDays',
}
