/** `adminWatchdog.pages.*`: the sub-routes of the watchdog page. */
export type WatchdogPagesTranslation = {
  nav: {
    label: string;
    overview: string;
    alerts: string;
    events: string;
    heartbeats: string;
    insights: string;
    actions: string;
  };
  overview: {
    viewHeartbeats: string;
    viewAlerts: string;
    openAlertsCount: string;
    verdictsTitle: string;
    verdictsFailed: string;
    verdictLink: string;
    reportTitle: string;
    reportDescription: string;
  };
  verdict: {
    incident: string;
    attack: string;
    posture: string;
    operational: string;
    activity: string;
  };
  facet: {
    verdict: string;
    status: string;
    outcome: string;
  };
  alerts: {
    description: string;
    emptyCheckOverview: string;
    acknowledgedLabel: string;
    ownWork: string;
    ackFilter: string;
    ackOpen: string;
    ackAcknowledged: string;
    ackAll: string;
    showDetails: string;
    hideDetails: string;
    kind: string;
    firstSeen: string;
    lastSeen: string;
    occurrences: string;
    id: string;
  };
  deliveryStatus: {
    pending: string;
    emailed: string;
    digesting: string;
    digested: string;
    stored: string;
    emailFailed: string;
  };
  actions: {
    description: string;
  };
  search: {
    hint: string;
  };
  export: {
    group: string;
    csv: string;
    json: string;
    markdown: string;
    exporting: string;
    failed: string;
    truncated: string;
  };
};
