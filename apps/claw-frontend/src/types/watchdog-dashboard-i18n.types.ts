/** `adminWatchdog.dashboard.*`: `/admin/security/watchdog/dashboard`. */
export type WatchdogDashboardTranslation = {
  nav: string;
  title: string;
  description: string;
  loading: string;
  loadFailed: string;
  attention: {
    title: string;
    description: string;
    empty: string;
    checkWatchers: string;
    openAlerts: string;
    lastSeen: string;
  };
  funnel: {
    title: string;
    description: string;
    attackRequests: string;
    refusedAtEdge: string;
    reachedApp: string;
    served: string;
    share: string;
  };
  attackers: {
    title: string;
    description: string;
    empty: string;
    address: string;
    requests: string;
    outcomes: string;
    ban: string;
    lastSeen: string;
    banned: string;
    notBanned: string;
    noOutcomes: string;
    profile: string;
  };
  families: {
    title: string;
    description: string;
    empty: string;
    total: string;
    bucket: string;
    other: string;
    unknown: string;
  };
  hours: {
    title: string;
    description: string;
    cell: string;
  };
  ack: {
    title: string;
    description: string;
    median: string;
    none: string;
    count: string;
  };
  selfTest: {
    title: string;
    passed: string;
    failed: string;
    never: string;
    lastOk: string;
    lastFailed: string;
    delay: string;
    delayUnknown: string;
  };
  help: {
    title: string;
    openGlossary: string;
    banned: string;
    notBanned: string;
    selfTest: string;
  };
};
