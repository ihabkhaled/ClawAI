import type { DetectorCatalogEntry } from './detector-catalog.types';

/** The outside-in exposure check, deployment markers and the exploit watch (ADR-284). */
export const OPERATIONS_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'exposure-port-open': {
    watcher: 'network',
    title: 'A port is newly open to the internet',
    meaning:
      'The outside check connected to a port on our public address that should not be reachable from the internet.',
    falsePositives: 'A port that was opened on purpose and not yet added to the expected list.',
    check: 'Look at the firewall rules and at which container publishes that port.',
    escalate: 'Immediately for a database, queue or Docker port. Close it first, then investigate.',
  },
  'exposure-file': {
    watcher: 'network',
    title: 'A private file can be downloaded by anyone',
    meaning:
      'The outside check asked our public site for a file such as the environment file or the git folder and received its contents.',
    falsePositives: 'A page on purpose published under that name whose text looks like the file.',
    check: 'Request the same path yourself and look at what comes back.',
    escalate: 'Immediately. Block the path and change every secret the file held.',
  },
  'exposure-header': {
    watcher: 'network',
    title: 'A security header is missing from the site',
    meaning:
      'The front page of the public site no longer sends one of the headers that tells browsers to protect visitors.',
    falsePositives: 'A maintenance page served during a deployment.',
    check: 'Look at the latest change to the web server or website configuration.',
    escalate: 'When it stays missing after the next check.',
  },
  'exposure-tls': {
    watcher: 'network',
    title: 'The secure connection setup is weak or broken',
    meaning:
      'The public site still accepts an old TLS version, or presents a certificate that a browser would refuse.',
    falsePositives: 'A certificate renewal in progress at the moment of the check.',
    check: 'Check the certificate dates and the allowed protocol versions in the web server.',
    escalate: 'When the certificate is refused: visitors cannot use the site.',
  },
  'exposure-unreachable': {
    watcher: 'network',
    title: 'The public site did not answer from outside',
    meaning: 'The outside check could not connect to the web port of our public address.',
    falsePositives: 'A short network problem, or a deployment restarting the web server.',
    check: 'Open the site from another network.',
    escalate: 'When the site is really down.',
  },
  'exposure-fixed': {
    watcher: 'network',
    title: 'An exposure problem is gone',
    meaning: 'Something the outside check reported earlier is no longer there.',
    falsePositives: 'A problem that comes and goes will report again.',
    check: 'Nothing, unless you did not expect it to be fixed.',
    escalate: 'Not needed.',
  },
  deployment: {
    watcher: 'container',
    title: 'A new version was deployed',
    meaning:
      'Marks on the timeline when a release went live, so a change in behaviour can be matched to it.',
    falsePositives: 'None. It records what the deployment script wrote.',
    check: 'Compare the alerts before and after it.',
    escalate: 'When nobody on the team started it.',
  },
  'cve-probed': {
    watcher: 'vuln',
    title: 'A weakness we are exposed to is being probed',
    meaning:
      'Requests in the logs are the kind used to exploit a published weakness, and the server runs a version that has it.',
    falsePositives: 'A product that is installed but not reachable from the internet.',
    check:
      'Open the posture page to see which version is running and whether any request was served.',
    escalate: 'Immediately. Upgrade the product or block the path.',
  },
};
