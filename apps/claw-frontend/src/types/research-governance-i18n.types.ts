/** Copy of the admin "Research budgets" page (`researchGovernance.*`), one file per locale. */
export type ResearchGovernanceLocaleTranslation = {
  title: string;
  description: string;
  loadFailed: string;
  saved: string;
  saving: string;
  saveSettings: string;
  /** `{level}` */
  levelName: string;
  errors: {
    invalid: string;
    saveFailed: string;
  };
  depth: {
    title: string;
    description: string;
    level5: string;
    level5Hint: string;
    speech: string;
    speechHint: string;
    platformContent: string;
    platformContentHint: string;
    fallback: string;
    queries: string;
    pages: string;
    reset: string;
  };
  prices: {
    title: string;
    description: string;
    /** `{provider}` */
    search: string;
    platform: string;
    fetch: string;
    extract: string;
    claimCheckDailyCap: string;
  };
  plans: {
    title: string;
    description: string;
    maxDepth: string;
    deepRuns: string;
    mediaMinutes: string;
    budget: string;
    /** `{plan}` */
    remove: string;
    add: string;
    empty: string;
    needsPlanAccess: string;
  };
  costs: {
    title: string;
    description: string;
    byUser: string;
    byThread: string;
    window: string;
    /** `{days}` */
    lastDays: string;
    loadFailed: string;
    empty: string;
    noPrices: string;
    /** `{runs}` `{deepRuns}` `{searches}` `{pages}` `{estimate}` */
    totals: string;
    /** `{user}` */
    owner: string;
    /** `{ref}` */
    jobRef: string;
    col: {
      user: string;
      thread: string;
      runs: string;
      deepRuns: string;
      searches: string;
      pages: string;
      estimate: string;
    };
  };
  health: {
    title: string;
    description: string;
    refresh: string;
    loadFailed: string;
    empty: string;
    breakerOpen: string;
    on: string;
    off: string;
    noCalls: string;
    col: {
      name: string;
      state: string;
      ok: string;
      failed: string;
      timeout: string;
      skipped: string;
      failureRate: string;
    };
  };
};
