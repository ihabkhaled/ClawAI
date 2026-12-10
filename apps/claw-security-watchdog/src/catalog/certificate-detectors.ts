import type { DetectorCatalogEntry } from './detector-catalog.types';

/** TLS certificates and known software weaknesses. */
export const CERTIFICATE_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'new-vulnerability': {
    watcher: 'vuln',
    title: 'A new weakness was found in a software package',
    meaning:
      'The daily dependency scan found a serious published weakness it had not seen before. It is raised higher if the same service had suspicious activity in the last hour.',
    falsePositives: 'A weakness in a part of the package that your code never uses.',
    check: 'Read the advisory and see whether a fixed version exists.',
    escalate:
      'When it is critical and reachable from the internet, or marked as possibly being exploited.',
  },
  'tls-cert-expired': {
    watcher: 'cert, nginx',
    title: 'A website certificate has expired',
    meaning: 'The security certificate is past its end date. Browsers will warn visitors away.',
    falsePositives: 'An old certificate file that is no longer used.',
    check: 'Open the site in a browser and look at the certificate date.',
    escalate: 'Immediately. Renew it and reload the web server.',
  },
  'tls-cert-expiring-soon': {
    watcher: 'cert, nginx',
    title: 'A website certificate will expire soon',
    meaning:
      'The certificate ends soon. Domain checks warn from 30 days before, and the web server file check from 14 days.',
    falsePositives: 'Automatic renewal that has not run yet.',
    check: 'Check that automatic renewal is working.',
    escalate: 'When 3 days or fewer are left.',
  },
  'tls-cert-unparseable': {
    watcher: 'nginx',
    title: 'The certificate file is damaged',
    meaning: 'The web server certificate file exists but cannot be read as a certificate.',
    falsePositives: 'A renewal that was caught while writing the file.',
    check: 'Open the file and check it with a certificate tool.',
    escalate:
      'When it stays broken. The web server may fail to start. Restore or renew the certificate.',
  },
  'tls-cert-unreadable': {
    watcher: 'cert',
    title: 'A website certificate could not be checked',
    meaning: 'The watchdog could not connect to a domain and read its certificate.',
    falsePositives: 'A short network or name lookup problem.',
    check: 'Open the site in a browser.',
    escalate: 'When the site is down or shows a certificate error.',
  },
  'tls-cert-missing': {
    watcher: 'cert',
    title: 'A certificate is missing',
    meaning:
      'The name means an expected certificate is not there. No watcher in the current code sends this kind.',
    falsePositives: 'An older stored event or a test record.',
    check: 'Open the site in a browser and look at its certificate.',
    escalate: 'When the site has no valid certificate.',
  },
};
