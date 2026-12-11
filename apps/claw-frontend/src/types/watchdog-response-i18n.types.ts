/** `adminWatchdog.response.*`: automatic blocks (ADR-282). */
export type WatchdogResponseTranslation = {
  nav: string;
  title: string;
  description: string;
  loading: string;
  loadFailed: string;
  switchLabel: string;
  rules: string;
  counts: string;
  writeFailing: string;
  adminsUnknown: string;
  activeTitle: string;
  activeEmpty: string;
  historyTitle: string;
  historyEmpty: string;
  decidedAt: string;
  expiresAt: string;
  unblockedBy: string;
  unblock: string;
  confirmTitle: string;
  confirmDescription: string;
  saved: string;
  saveFailed: string;
  unblocked: string;
  unblockFailed: string;
  status: { active: string; lifted: string; expired: string; skipped: string };
  skip: {
    protectedNetwork: string;
    ownAddress: string;
    searchCrawler: string;
    crawlerListUnavailable: string;
    recentAdmin: string;
    adminCheckUnavailable: string;
    unblockedByAdmin: string;
    activeCap: string;
    hourlyCap: string;
  };
  enforcement: { applied: string; waiting: string; refused: string };
  helper: { ok: string; missing: string; stale: string; jailMissing: string; failing: string };
};

/** `adminWatchdog.ai.*`: AI advice on alerts (ADR-282). */
export type WatchdogAiTranslation = {
  nav: string;
  title: string;
  description: string;
  advisory: string;
  loading: string;
  loadFailed: string;
  switchLabel: string;
  provider: string;
  model: string;
  dailyCap: string;
  capTooSmall: string;
  inputPrice: string;
  outputPrice: string;
  save: string;
  saved: string;
  saveFailed: string;
  spentToday: string;
  recentTitle: string;
  recentEmpty: string;
  alertTitle: string;
  analyse: string;
  analysing: string;
  analyseFailed: string;
  confidence: string;
  assessment: { likelyReal: string; likelyFalsePositive: string; unclear: string };
  failure: {
    connectorUnavailable: string;
    modelUnreachable: string;
    modelRefused: string;
    unreadableReply: string;
  };
  error: { disabled: string; dailyCap: string; busy: string };
};
