import type { DetectorCatalogEntry } from './detector-catalog.types';

/** Open ports, outbound connections and the bans fail2ban made. */
export const NETWORK_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'unexpected-open-port': {
    watcher: 'network',
    title: 'An unexpected port is open',
    meaning:
      'The server is listening to the outside on a port that is not on the expected list. By default only remote login and web ports are expected.',
    falsePositives: 'A hosting provider tool, or a service you opened on purpose.',
    check: 'The alert names the port and the program holding it.',
    escalate: 'When you do not know the program, or it is a database. Close the port.',
  },
  'unexpected-outbound': {
    watcher: 'network',
    title: 'An internal service connected to the internet',
    meaning:
      'A service that should stay internal opened a connection to an outside address that is not on its allowed list.',
    falsePositives:
      'A new feature calling a new provider, or a provider that changed its addresses.',
    check: 'Look up who owns the destination address and what the service was doing.',
    escalate: 'When you cannot explain the destination. Data may be leaving the server.',
  },
  'fail2ban-ban': {
    watcher: 'fail2ban',
    title: 'An address was blocked',
    meaning:
      'The server intrusion blocker (fail2ban) banned an address after it misbehaved. The watchdog only records it.',
    falsePositives: 'A team member who mistyped a password too often.',
    check: 'See which rule (jail) banned it and whether the address is yours.',
    escalate: 'Rarely. Act if it is your own address, or the same attacker keeps coming back.',
  },
  'fail2ban-ban-burst': {
    watcher: 'fail2ban',
    title: 'Many addresses were blocked at once',
    meaning:
      'fail2ban banned more than 25 addresses under one rule in a few seconds. The extra ones are summed into this one event.',
    falsePositives: 'A scanning wave that is normal on the internet.',
    check: 'Look at the rule name, the count and the sample addresses.',
    escalate: 'When it keeps happening or the site gets slow.',
  },
  'fail2ban-ban-spike': {
    watcher: 'network',
    title: 'Bans rose sharply',
    meaning: 'At least 10 new bans appeared between two checks, about half a minute apart.',
    falsePositives: 'A wave of ordinary internet scanners.',
    check: 'See which rules the bans came from.',
    escalate: 'When it continues, or sign-ins succeed from similar addresses.',
  },
  'fail2ban-unban': {
    watcher: 'fail2ban',
    title: 'A block was lifted',
    meaning: 'fail2ban removed a ban, usually because the ban time ran out.',
    falsePositives: 'None. This is normal activity.',
    check: 'Nothing, unless you did not expect that address to be allowed again.',
    escalate: 'When someone lifted a ban on an attacker by hand without a reason.',
  },
  'fail2ban-unban-burst': {
    watcher: 'fail2ban',
    title: 'Many blocks were lifted at once',
    meaning: 'More than 25 bans under one rule ended in a few seconds.',
    falsePositives: 'Many bans expiring together, or the blocker restarting.',
    check: 'See whether fail2ban restarted.',
    escalate: 'When someone cleared the bans on purpose and nobody on the team did.',
  },
};
