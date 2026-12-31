export type WatchdogAttackResultTranslation = {
  succeeded: string;
  failed: string;
  cannotProve: string;
};

/** `adminWatchdog.attack.*`: what an attack got, and the detail of an alert. */
export type WatchdogAttackTranslation = {
  outcome: WatchdogAttackOutcomeTranslation;
  /** One sentence per outcome. */
  meaning: WatchdogAttackOutcomeTranslation;
  /** Whether the attack worked, and why we say so. */
  result: WatchdogAttackResultTranslation;
  resultReason: WatchdogAttackResultTranslation;
  /** One sentence saying whose problem it is and what to do next. */
  nextStep: WatchdogAttackNextStepTranslation;
  overview: {
    title: string;
    note: string;
    refused: string;
    served: string;
    review: string;
    link: string;
    failed: string;
  };
  part: {
    path: string;
    query: string;
    referer: string;
    userAgent: string;
  };
  logs: {
    title: string;
    truncated: string;
    forged: string;
    code: string;
    statement: string;
    state: {
      notTaken: string;
      collecting: string;
      collected: string;
      empty: string;
      partial: string;
      unavailable: string;
      skipped: string;
    };
    reason: {
      notConfigured: string;
      serviceUnreachable: string;
      timeout: string;
      badResponse: string;
      hourlyCap: string;
      tooOld: string;
      storeError: string;
    };
    match: {
      requestId: string;
      sourceAddress: string;
      serviceError: string;
    };
  };
  detail: {
    who: string;
    what: string;
    outcome: string;
    history: string;
    context: string;
    guidance: string;
    loading: string;
    failed: string;
    noEvidence: string;
    noOutcome: string;
    outcomeCounts: string;
    address: string;
    userAgent: string;
    referer: string;
    method: string;
    path: string;
    matches: string;
    logFile: string;
    logLine: string;
    query: string;
    database: string;
    timeline: string;
    scanner: string;
    host: string;
    upstream: string;
    requestId: string;
    status: string;
    bytes: string;
  };
  context: {
    unavailable: string;
    window: string;
    signedIn: string;
    adminAccess: string;
    relatedAlerts: string;
    relatedEvents: string;
    noBans: string;
    ban: string;
  };
  guidance: {
    none: string;
    meaning: string;
    falsePositives: string;
    check: string;
    escalate: string;
  };
  actions: {
    copyJson: string;
    openEvents: string;
    copyBanCommand: string;
    copyLogCommand: string;
    copied: string;
    copyFailed: string;
  };
};

export type WatchdogAttackNextStepTranslation = {
  systemProblem: string;
  failedAttempt: string;
  unproven: string;
};

export type WatchdogAttackOutcomeTranslation = {
  refusedAtEdge: string;
  rateLimited: string;
  refused: string;
  notFound: string;
  redirected: string;
  served: string;
  serverError: string;
  unknown: string;
};
