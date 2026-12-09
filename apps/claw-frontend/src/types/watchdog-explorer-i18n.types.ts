/** `adminWatchdog.explorer.*`: the events explorer, heartbeat history and insights of the watchdog page. */
export type WatchdogExplorerTranslation = {
  tabs: {
    views: string;
    current: string;
    history: string;
  };
  sections: {
    events: string;
  };
  col: {
    domain: string;
    status: string;
    severity: string;
    last: string;
    reason: string;
    message: string;
    time: string;
    source: string;
    kind: string;
    summary: string;
    state: string;
  };
  table: {
    search: string;
    searchPlaceholder: string;
    from: string;
    to: string;
    clear: string;
    sortBy: string;
    sortedAsc: string;
    sortedDesc: string;
    rowsPerPage: string;
    range: string;
    previous: string;
    next: string;
    pageOf: string;
    pagination: string;
    loading: string;
    empty: string;
    emptyFiltered: string;
    failed: string;
    updating: string;
    showEvidence: string;
    hideEvidence: string;
    evidence: string;
    evidenceTruncated: string;
    noEvidence: string;
    selected: string;
    noValues: string;
    interval: string;
  };
  facet: {
    severity: string;
    domain: string;
    source: string;
    kind: string;
    state: string;
  };
  severity: {
    low: string;
    medium: string;
    high: string;
    critical: string;
  };
  state: {
    active: string;
    idle: string;
    silenced: string;
  };
  events: {
    title: string;
    description: string;
  };
  history: {
    title: string;
    description: string;
  };
  insights: {
    title: string;
    description: string;
    windowLabel: string;
    h24: string;
    d7: string;
    d30: string;
    events: string;
    totalEvents: string;
    timeline: string;
    chartLabel: string;
    bucket: string;
    topSources: string;
    topKinds: string;
    topDomains: string;
    noData: string;
    anomalies: string;
    noAnomalies: string;
    anomaly: string;
    filterBy: string;
    loading: string;
    loadFailed: string;
  };
  actions: {
    source: string;
    target: string;
    sourceName: {
      autoAction: string;
      fail2ban: string;
      host: string;
    };
  };
};
