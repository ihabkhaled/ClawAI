/** Copy of the admin Deep research dashboard (`deepResearchDashboard.*`), one file per locale. */
export type DeepResearchDashboardLocaleTranslation = {
  title: string;
  description: string;
  nav: string;
  loading: string;
  loadFailed: string;
  windowLabel: string;
  windowDays: string;
  privacyNote: string;
  switches: {
    title: string;
    on: string;
    off: string;
    edit: string;
    jobsToday: string;
    monthSpend: string;
    monthCap: string;
    noMonthCap: string;
  };
  queue: {
    title: string;
    legend: string;
    oldestWait: string;
    nothingWaiting: string;
  };
  measures: {
    title: string;
    k1: string;
    k2: string;
    k3: string;
    pagesLine: string;
    searchesLine: string;
  };
  jobs: {
    total: string;
    partialShare: string;
    failedShare: string;
    byStatus: string;
    byPlan: string;
    noPlan: string;
  };
  status: {
    queued: string;
    running: string;
    writing: string;
    completed: string;
    partial: string;
    cancelled: string;
    failed: string;
  };
  failures: {
    title: string;
    routesTitle: string;
    empty: string;
    robots: string;
    domainBlocked: string;
    timeout: string;
    httpError: string;
    thin: string;
    notReadable: string;
    allowance: string;
    other: string;
  };
  routes: {
    live: string;
    feed: string;
    api: string;
    vendor: string;
    archive: string;
    snippet: string;
  };
  spend: {
    vendorToday: string;
    capLine: string;
    capUnknown: string;
    windowCost: string;
    windowVendorCost: string;
  };
  refunds: {
    title: string;
    paidLine: string;
  };
  table: {
    title: string;
    search: string;
    searchHint: string;
    status: string;
    allStatuses: string;
    plan: string;
    planHint: string;
    from: string;
    to: string;
    apply: string;
    reset: string;
    empty: string;
    loadFailed: string;
    pageOf: string;
    totalLine: string;
    removed: string;
    columns: {
      job: string;
      user: string;
      status: string;
      plan: string;
      origin: string;
      billing: string;
      started: string;
      duration: string;
      pages: string;
      cost: string;
      vendor: string;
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
};
