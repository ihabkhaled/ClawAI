/** Wire values of the signals API and the label key of each. */
export const WATCHDOG_SIGNAL_CHANGE_KEYS: Readonly<Record<string, string>> = {
  address: 'adminWatchdog.signals.changes.address',
  country: 'adminWatchdog.signals.changes.country',
  userAgent: 'adminWatchdog.signals.changes.program',
};

export const WATCHDOG_SIGNAL_LAYER_KEYS: Readonly<Record<string, string>> = {
  edge: 'adminWatchdog.signals.layers.edge',
  connections: 'adminWatchdog.signals.layers.connections',
  service: 'adminWatchdog.signals.layers.service',
};

export const WATCHDOG_SIGNAL_BOT_CLASS_KEYS: Readonly<Record<string, string>> = {
  'verified-crawler': 'adminWatchdog.signals.botClasses.verified',
  'fake-crawler': 'adminWatchdog.signals.botClasses.fake',
  'unchecked-crawler': 'adminWatchdog.signals.botClasses.unchecked',
  automation: 'adminWatchdog.signals.botClasses.automation',
  browser: 'adminWatchdog.signals.botClasses.browser',
};
