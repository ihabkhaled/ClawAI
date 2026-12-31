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
    start: string;
    starting: string;
  };
  scope: {
    advanced: string;
    languages: string;
    languageAutomatic: string;
    languageSingle: string;
    languageChosen: string;
    languageAll: string;
    languagesShortfall: string;
    languagesHint: string;
    dates: string;
    dateAuto: string;
    dateDay: string;
    dateWeek: string;
    dateMonth: string;
    dateYear: string;
    dateAll: string;
    dateCustom: string;
    from: string;
    to: string;
    incomplete: string;
  };
  disclosure: {
    withdraw: string;
    withdrawTitle: string;
    withdrawBody: string;
    withdrawFailed: string;
    title: string;
    intro: string;
    categoryCredential: string;
    categoryPersonal: string;
    categoryHealthMoney: string;
    categoryConfidential: string;
    recipients: string;
    limits: string;
    credential: string;
    edit: string;
    remove: string;
    send: string;
  };
  voice: {
    button: string;
    title: string;
    leaves: string;
    cost: string;
    review: string;
    confirm: string;
    cancel: string;
    recording: string;
    stop: string;
    discard: string;
    transcribing: string;
    added: string;
    failed: string;
    micFailed: string;
  };
  cost: {
    who: string;
    limits: string;
    spendStop: string;
    searchTexts: string;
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
    pageCap: string;
    saturated: string;
    noNewQueries: string;
    providersUnavailable: string;
    noSearchProvider: string;
    allowanceUsed: string;
    cancelledByUser: string;
    featureOff: string;
    planChanged: string;
    tooManyRestarts: string;
    consentMissing: string;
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
    outOfRange: string;
    onlyValue: string;
    title: string;
    description: string;
    usage: string;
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
    maxCost: string;
    saved: string;
    saveFailed: string;
    invalid: string;
    loadFailed: string;
  };
};
