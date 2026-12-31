/** `adminWatchdog.operations.*`: the "On call" and "Posture" pages (ADR-284). */
export type WatchdogOperationsTranslation = {
  nav: { onCall: string; posture: string };
  loading: string;
  loadFailed: string;
  watchers: {
    heading: string;
    allReporting: string;
    someMissing: string;
    silent: string;
    blind: string;
    jobs: {
      'exposure-check': string;
      'deployment-markers': string;
      'exploit-watch': string;
      'metric-alerts': string;
    };
  };
  onCall: {
    heading: string;
    description: string;
    nothing: string;
    more: string;
    allAlerts: string;
    lastDeployment: string;
  };
  posture: {
    heading: string;
    description: string;
    score: string;
    months: string;
    noRecord: string;
    nothingLost: string;
    pointsLost: string;
    count: string;
    rules: {
      'attack-succeeded': string;
      'urgent-alert-open': string;
      'old-alert-open': string;
      'watcher-silent': string;
      'watcher-blind': string;
      'exposure-critical': string;
      'exposure-weakness': string;
      'exposure-not-checked': string;
      'probed-weakness-affected': string;
    };
  };
  exposure: {
    heading: string;
    notConfigured: string;
    notYet: string;
    checked: string;
    clean: string;
    openPorts: string;
    certificate: string;
    inconclusive: string;
  };
  cves: {
    heading: string;
    notYet: string;
    none: string;
    noInventory: string;
    requests: string;
    running: string;
    verdict: { affected: string; 'not-affected': string; 'not-running': string; unknown: string };
  };
  deployments: { heading: string; none: string; alerts: string; services: string };
  siemExport: { cef: string; ocsf: string };
};
