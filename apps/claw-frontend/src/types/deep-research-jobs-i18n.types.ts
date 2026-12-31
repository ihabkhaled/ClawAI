/** Copy of the Deep research jobs page (`deepResearchJobs.*`), one file per locale. */
export type DeepResearchJobsLocaleTranslation = {
  nav: string;
  title: string;
  emptyTitle: string;
  emptyDescription: string;
  noMatchTitle: string;
  noMatchDescription: string;
  caption: string;
  sourcesCell: string;
  columns: {
    title: string;
    status: string;
    started: string;
    duration: string;
    sources: string;
    origin: string;
    billing: string;
    actions: string;
  };
  status: {
    queued: string;
    running: string;
    writing: string;
    extending: string;
    pausedBudget: string;
    pausedOwner: string;
    waitingRemote: string;
    working: string;
    completed: string;
    completedPartial: string;
    cancelled: string;
    failed: string;
  };
  pause: {
    budget: string;
    owner: string;
    consent: string;
    outage: string;
    busy: string;
    deadline: string;
    extending: string;
    noTopUp: string;
    amountLabel: string;
    add: string;
    addAmount: string;
    range: string;
    finish: string;
    finishTitle: string;
    finishBody: string;
    keep: string;
    failed: string;
  };
  money: {
    title: string;
    limit: string;
    used: string;
    held: string;
    left: string;
    charged: string;
    returned: string;
    lineBase: string;
    lineVideo: string;
    lineLanguages: string;
    lineExhaustive: string;
    lineReview: string;
    lineUsed: string;
    chargedInFull: string;
    jobChargedInFull: string;
  };
  /** The server's amounts, added to the cancel and finish questions. */
  consequence: {
    cancelNow: string;
    finishNow: string;
  };
  ownerPause: {
    pause: string;
    resume: string;
    pausing: string;
    until: string;
    finish: string;
    finishTitle: string;
    finishBody: string;
    confirm: string;
    keep: string;
    failed: string;
    redirect: {
      open: string;
      title: string;
      body: string;
      label: string;
      remaining: string;
      money: string;
      confirm: string;
      keep: string;
    };
  };
  origin: {
    page: string;
    chat: string;
  };
  billing: {
    included: string;
    paid: string;
    exempt: string;
  };
  sourceType: {
    news: string;
    agency: string;
    forum: string;
    blog: string;
    social: string;
    video: string;
    academic: string;
    official: string;
    reference: string;
    other: string;
  };
  readRoute: {
    live: string;
    feed: string;
    api: string;
    vendor: string;
    archive: string;
    snippet: string;
  };
  ownership: {
    state: string;
    mainstream: string;
    independent: string;
  };
  search: {
    label: string;
    placeholder: string;
  };
  filters: {
    status: string;
    statusAll: string;
    origin: string;
    originAll: string;
    billing: string;
    billingAll: string;
    language: string;
    languageAll: string;
    report: string;
    reportAny: string;
    reportYes: string;
    reportNo: string;
    from: string;
    to: string;
    clear: string;
  };
  sort: {
    label: string;
    relevance: string;
    createdAt: string;
    title: string;
    status: string;
    duration: string;
    sources: string;
    origin: string;
    billing: string;
    ascending: string;
    descending: string;
  };
  actions: {
    open: string;
    more: string;
    cancel: string;
    delete: string;
    exportMarkdown: string;
    exportPdf: string;
  };
  delete: {
    title: string;
    body: string;
  };
  errors: {
    load: string;
    loadJob: string;
    cancel: string;
    delete: string;
    export: string;
    noReport: string;
    pauseDecided: string;
    nothingToFinish: string;
    pauseUnavailable: string;
    reportFundsSpent: string;
  };
  form: {
    model: string;
    modelDefault: string;
    modelHint: string;
    focus: string;
    focusPlaceholder: string;
    focusHint: string;
  };
  allowance: {
    left: string;
    noneLeft: string;
    noneLeftBudget: string;
    unlimited: string;
    exempt: string;
  };
  consent: {
    title: string;
    body: string;
    bodyNoPrice: string;
    confirm: string;
    confirmNoPrice: string;
  };
  budget: {
    title: string;
    body: string;
    /** The box opened with included jobs left: an extra job with its own budget. */
    bodyExtra: string;
    /** The start card's line for a job bought with a budget (replaces "you are not charged money"). */
    who: string;
    label: string;
    /** Heading of the optional extras a job can be given. */
    options: string;
    range: string;
    fee: string;
    confirm: string;
    buyTitle: string;
    buyBody: string;
    buyCta: string;
    buyNoCredit: string;
  };
  quote: {
    title: string;
    body: string;
    kept: string;
    keptForever: string;
    dailyLimit: string;
    unavailable: string;
  };
  refusal: {
    noCreditOrLimit: string;
    emailNotVerified: string;
    accountTooNew: string;
    budgetOutOfRange: string;
  };
  report: {
    versionLabel: string;
    written: string;
    version: string;
    languageLabel: string;
    original: string;
    translating: string;
    edit: string;
    editLabel: string;
    save: string;
    cancel: string;
    translateFailed: string;
    saveFailed: string;
  };
  detail: {
    back: string;
    openChat: string;
    report: string;
    reportNote: string;
    writing: string;
    noReport: string;
    sources: string;
    noSources: string;
    languageUnknown: string;
    notOpened: string;
    notOpenedHint: string;
    counters: string;
    fromSearch: string;
    notFoundTitle: string;
    notFoundDescription: string;
    keptUntil: string;
    noExpiry: string;
  };
};
