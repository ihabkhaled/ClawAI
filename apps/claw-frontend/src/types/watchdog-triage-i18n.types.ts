/** `adminWatchdog.triage.*`: alert triage, bulk acknowledge, suppression rules and false positives. */
export type WatchdogTriageTranslation = {
  nav: string;
  title: string;
  loading: string;
  loadFailed: string;
  byline: string;
  notes: {
    title: string;
    empty: string;
    label: string;
    add: string;
    added: string;
    failed: string;
  };
  snooze: {
    title: string;
    until: string;
    hour1: string;
    hours4: string;
    day1: string;
    days3: string;
    week1: string;
    done: string;
    failed: string;
  };
  resolve: {
    title: string;
    reason: string;
    markFalsePositive: string;
    markHandled: string;
    isFalsePositive: string;
    isHandled: string;
    done: string;
    failed: string;
  };
  bulk: {
    selectAll: string;
    selectOne: string;
    selected: string;
    acknowledge: string;
    clear: string;
    done: string;
    failed: string;
  };
  suppressions: {
    title: string;
    description: string;
    neverHides: string;
    loading: string;
    loadFailed: string;
    empty: string;
    createTitle: string;
    kind: string;
    source: string;
    sourceOptional: string;
    pathPrefix: string;
    pathPrefixOptional: string;
    anySource: string;
    anyPath: string;
    reason: string;
    days: string;
    create: string;
    created: string;
    createFailed: string;
    author: string;
    expires: string;
    hits: string;
    active: string;
    expired: string;
    revoked: string;
    revoke: string;
    revokeTitle: string;
    revokeDescription: string;
    revokeDone: string;
    revokeFailed: string;
  };
  falsePositives: {
    title: string;
    description: string;
    loading: string;
    loadFailed: string;
    empty: string;
    noPattern: string;
    summary: string;
  };
};
