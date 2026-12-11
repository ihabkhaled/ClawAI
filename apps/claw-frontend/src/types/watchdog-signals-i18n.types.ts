type WatchdogSignalSectionText = { title: string; description: string };

/** `adminWatchdog.signals.*` */
export type WatchdogSignalsTranslation = {
  nav: string;
  title: string;
  description: string;
  loading: string;
  loadFailed: string;
  empty: string;
  sections: {
    secrets: WatchdogSignalSectionText;
    outbound: WatchdogSignalSectionText;
    decoys: WatchdogSignalSectionText;
    accounts: WatchdogSignalSectionText;
    sessions: WatchdogSignalSectionText;
    rateAddresses: WatchdogSignalSectionText;
    rateBudgets: WatchdogSignalSectionText;
    botClasses: WatchdogSignalSectionText;
    botNames: WatchdogSignalSectionText;
    botAddresses: WatchdogSignalSectionText;
  };
  columns: {
    when: string;
    address: string;
    request: string;
    program: string;
    account: string;
    changed: string;
    country: string;
    alerted: string;
    failed: string;
    succeeded: string;
    addresses: string;
    lastFailed: string;
    lastSucceeded: string;
    keyType: string;
    where: string;
    confirmed: string;
    budget: string;
    refusedBy: string;
    times: string;
    visitorType: string;
    name: string;
    requests: string;
    service: string;
    destination: string;
    attacker: string;
    attackRequest: string;
  };
  changes: { address: string; country: string; program: string };
  layers: { edge: string; connections: string; service: string };
  botClasses: {
    verified: string;
    fake: string;
    unchecked: string;
    automation: string;
    browser: string;
  };
  notes: { feedError: string; feedWaiting: string; scanLast: string; scanNever: string };
};
