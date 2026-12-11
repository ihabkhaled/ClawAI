/** Copy of background research (`deepResearch.*`, ADR-253), one file per locale. */
export type DeepResearchLocaleTranslation = {
  title: string;
  description: string;
  composerLink: string;
  form: {
    title: string;
    topic: string;
    topicPlaceholder: string;
    questions: string;
    questionsHint: string;
    maxQueries: string;
    consent: string;
    start: string;
    starting: string;
  };
  cost: {
    who: string;
    limits: string;
    estimate: string;
    noPrices: string;
    usedThisMonth: string;
  };
  jobs: {
    title: string;
    emptyTitle: string;
    emptyDescription: string;
  };
  status: {
    queued: string;
    running: string;
    completed: string;
    cancelled: string;
    failed: string;
  };
  stop: {
    queryCap: string;
    timeCap: string;
    costCap: string;
    saturated: string;
    noNewQueries: string;
    providersUnavailable: string;
    noSearchProvider: string;
    allowanceUsed: string;
    cancelledByUser: string;
    featureOff: string;
    planChanged: string;
    tooManyRestarts: string;
    internalError: string;
  };
  refusal: {
    switchedOff: string;
    notOnPlan: string;
    planUnreadable: string;
    alreadyRunning: string;
    queueFull: string;
    dailyLimit: string;
    tooManyStarts: string;
    monthlyUsed: string;
    platformBudget: string;
    userBudget: string;
  };
  progress: {
    label: string;
    searches: string;
    pages: string;
    sources: string;
    failed: string;
    waiting: string;
  };
  actions: {
    view: string;
    cancel: string;
    cancelling: string;
    useInChat: string;
    openingChat: string;
  };
  result: {
    title: string;
    chatHint: string;
  };
  report: {
    title: string;
    note: string;
    writing: string;
    unavailable: string;
    sources: string;
  };
  errors: {
    start: string;
    cancel: string;
    attach: string;
    load: string;
  };
  admin: {
    title: string;
    description: string;
    usage: string;
    enabled: string;
    enabledHint: string;
    concurrent: string;
    queued: string;
    perUser: string;
    daily: string;
    maxQueries: string;
    maxPages: string;
    maxMinutes: string;
    interval: string;
    budget: string;
    budgetHint: string;
    plans: string;
    plansHint: string;
    addPlan: string;
    removePlan: string;
    monthlyJobs: string;
    maxCost: string;
    saved: string;
    saveFailed: string;
    invalid: string;
    loadFailed: string;
  };
};
