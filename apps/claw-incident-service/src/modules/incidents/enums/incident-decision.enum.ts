/** What a budget answered. UNAVAILABLE covers an error, a timeout and a malformed reply: it is a refusal. */
export enum IncidentBudgetOutcome {
  ALLOWED = 'ALLOWED',
  EXCEEDED = 'EXCEEDED',
  UNAVAILABLE = 'UNAVAILABLE',
}

/** Which budget refused. For metrics only, never told to the caller. */
export enum IncidentBudgetScope {
  ADDRESS = 'address',
  ACCOUNT = 'account',
  NEW_ACCOUNT = 'new_account',
  INSTALLATION = 'installation',
  KEY = 'key',
  GLOBAL = 'global',
  ACCOUNT_EVENTS_DAY = 'account_events_day',
  GLOBAL_EVENTS_DAY = 'global_events_day',
  REGISTRATION = 'registration',
  /** Charged before the signing key is looked up, so a made-up key id is not a free database read. */
  LOOKUP_ACCOUNT = 'lookup_account',
  LOOKUP_ADDRESS = 'lookup_address',
}

/** What claiming a nonce answered. */
export enum IncidentNonceOutcome {
  CLAIMED = 'CLAIMED',
  /** The same key sent the same nonce with the same bytes: a retry. Carry on, the store is idempotent. */
  SAME_BODY = 'SAME_BODY',
  /** The same key sent the same nonce with other bytes: refuse with the one 401. */
  REUSED = 'REUSED',
  UNAVAILABLE = 'UNAVAILABLE',
}

/** What the challenge store answered. A challenge is consumed by the first read, right or wrong. */
export enum IncidentChallengeOutcome {
  CONSUMED = 'CONSUMED',
  UNKNOWN = 'UNKNOWN',
  UNAVAILABLE = 'UNAVAILABLE',
}
