/** `auth.signupUnavailable.*`: the 403 SIGNUP_UNAVAILABLE refusal. Says no reason (rule 43). */
export type SignupUnavailableTranslation = {
  title: string;
  description: string;
};

/** `adminAbuse.*`: the admin "Abuse protection" page and the abuse history in the user dialog. */
export type AdminAbuseTranslation = {
  title: string;
  description: string;
  groups: {
    switchTitle: string;
    switchDescription: string;
    triggersTitle: string;
    triggersDescription: string;
    suspensionsTitle: string;
    suspensionsDescription: string;
    retentionTitle: string;
    retentionDescription: string;
  };
  fields: {
    enabled: string;
    enabledOn: string;
    enabledOff: string;
    windowMinutes: string;
    windowMinutesHelp: string;
    rateLimitTrips: string;
    rateLimitTripsHelp: string;
    forbiddenProbes: string;
    forbiddenProbesHelp: string;
    ssrfRefusals: string;
    ssrfRefusalsHelp: string;
    firstSuspensionMinutes: string;
    secondSuspensionMinutes: string;
    thirdSuspensionMinutes: string;
    escalationWindowDays: string;
    escalationWindowDaysHelp: string;
    signalRetentionDays: string;
    signalRetentionDaysHelp: string;
    /** `{value}` the default, `{min}` and `{max}` the range the server accepts. */
    defaultAndRange: string;
  };
  /** The abuse history panel in the user detail dialog. */
  history: {
    title: string;
    loading: string;
    loadFailed: string;
    empty: string;
    switchedOff: string;
    suspensionsTitle: string;
    noSuspensions: string;
    signalsTitle: string;
    noSignals: string;
    /** `{level}`: the rung of the ladder. */
    step: string;
    active: string;
    lifted: string;
    served: string;
    /** `{start}` and `{end}`: formatted dates. */
    period: string;
    /** `{date}`. */
    liftedOn: string;
    /** `{date}` and `{user}`: the administrator's account id. */
    liftedOnBy: string;
    /** `{signal}` and `{count}`: one line of the evidence a suspension was decided on. */
    evidenceItem: string;
    counted: string;
    flagOnly: string;
    /** `{count}`, `{source}` (a service or route name) and `{date}`. */
    signalDetail: string;
    /** `{count}`. */
    bannedDeviceSignins: string;
    /** `{count}`. */
    tokenReuseEvents: string;
    codes: {
      RATE_LIMIT_TRIPPED: string;
      FORBIDDEN_PROBE: string;
      SSRF_REFUSED: string;
      TOKEN_REUSE: string;
      BANNED_DEVICE_SIGNIN: string;
      ATTACK_BLOCK: string;
    };
  };
};

export type AbuseDefenseLocaleTranslation = {
  navigationLabel: string;
  signupUnavailable: SignupUnavailableTranslation;
  admin: AdminAbuseTranslation;
};
