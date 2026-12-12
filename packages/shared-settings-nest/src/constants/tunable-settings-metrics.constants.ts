/** The `# HELP` text of every series the settings registry writes. No value of a setting is ever in a label or a sample. */
export const SETTINGS_METRIC_HELP = {
  invalid: 'Times the reader found a stored value invalid and refused it, by registry key.',
  loadFailures: 'Failed loads of the settings table; the last good values keep being served.',
  changes:
    'Admin updates and resets of a setting, by registry key and its danger level (none, caution, dangerous). Per replica: use sum().',
  staleSeconds: 'Seconds the table has not loaded while loads fail; 0 when healthy.',
  invalidKeys:
    'Settings whose stored value is invalid right now (the default or last good value is served).',
  loadedRows: 'Rows of the settings table in the last successful load.',
  loadedMaxVersion: 'Highest row version in the last successful load.',
  loadedTimestamp: 'Unix time of the last successful load.',
  loadedInfo:
    'Always 1; the fingerprint label is a hash of the loaded key:version pairs and is the same on every replica serving the same table.',
} as const;
