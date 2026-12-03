/**
 * What the research views say about a stored run: warnings, errors, steps, tools and modes. Every
 * sentence is fixed; nothing research-service or a search vendor wrote reaches the page.
 */
export type ResearchNoticeLocaleTranslation = {
  page: {
    unread: string;
    notFound: string;
    refused: string;
    robots: string;
    busy: string;
    siteError: string;
    timeout: string;
    unreachable: string;
    notAllowed: string;
    tooLarge: string;
    humanCheck: string;
    planLimit: string;
    extractFailed: string;
    shortened: string;
    shell: string;
    injection: string;
    secrets: string;
  };
  search: {
    sourceFailed: string;
    sourceSlow: string;
    sourceSkipped: string;
    planLimit: string;
    combined: string;
    queryShortened: string;
    mainSkipped: string;
    extraSkipped: string;
    extraFailed: string;
    resultsPageUnread: string;
    platformSilent: string;
    weakResults: string;
    linksNotOpened: string;
    crawlNoUrl: string;
    robotsSkipped: string;
    extractSkipped: string;
    extractTimeUp: string;
    extractStopped: string;
    truncated: string;
    warned: string;
  };
  depth: {
    limited: string;
    planCap: string;
    levelFiveOff: string;
    planUnreadable: string;
    deepRunsUsed: string;
    budgetUsed: string;
    ledgerUnavailable: string;
  };
  check: { copies: string; figures: string; models: string };
  speech: {
    transcribed: string;
    transcribedPart: string;
    pending: string;
    limit: string;
    unavailable: string;
    site: string;
    file: string;
    oneFile: string;
  };
  deep: { summary: string; noSources: string };
  codes: {
    noProvider: string;
    rateLimited: string;
    repository: string;
    unsupported: string;
    notInPlan: string;
    planUnreadable: string;
    crawlLimit: string;
    crawlNoPages: string;
    crawlTimeout: string;
    crawlFailed: string;
  };
  tools: {
    webSearch: string;
    searchWith: string;
    searchCached: string;
    pageRead: string;
    browserRead: string;
    linkRead: string;
    siteCrawl: string;
    extract: string;
    captions: string;
    speech: string;
    deep: string;
    other: string;
  };
  phases: {
    search: string;
    searchExpansion: string;
    fetch: string;
    fetchDirect: string;
    fetchReused: string;
    fetchDedupe: string;
    frontier: string;
    extract: string;
    validate: string;
    claimModel: string;
    platforms: string;
    crawl: string;
    runFailed: string;
    other: string;
  };
  traceStatus: { ok: string; warning: string; error: string; skipped: string };
  modes: { detailed: string; compressed: string };
  sources: { search: string; fetch: string; scrape: string; repo: string };
  provenance: { label: string; items: string; warnings: string };
};
