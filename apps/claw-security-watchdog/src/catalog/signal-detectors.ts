import type { DetectorCatalogEntry } from './detector-catalog.types';

/** The security signals of `src/signals` (ADR-283). */
export const SIGNAL_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'decoy-hit': {
    watcher: 'log',
    title: 'A decoy address was requested',
    meaning:
      'Someone asked for a bait address, such as a fake administrator sign-in page or a fake secrets file. Nothing real is there and no page links to it, so the address was guessed by someone looking for a way in. The same address is reported once an hour.',
    falsePositives:
      'A person on your team testing the traps, a security scanner you ordered, or someone who followed a link a stranger sent them.',
    check:
      'Look at what else that address asked for, before and after. Check whether it also tried to sign in.',
    escalate:
      'When the same address later signs in, reaches a protected page or sends attack text that is answered. Block it.',
  },
  'secret-leaked': {
    watcher: 'log',
    title: 'A key or token showed up where it should not',
    meaning:
      'Text shaped like one of our keys or tokens was found in a log file or in a public web page. The alert says which kind and where, never the value. It is critical when it is provably ours or sits in something only our own programs write; in a request line anyone can type such text, so it is only a warning.',
    falsePositives:
      'A visitor or a scanner sending made-up key-shaped text in a request. An example key in a published help page.',
    check:
      'Open the place named in the alert on the server and see whether the key is a real one that works.',
    escalate:
      'Always when it is marked confirmed. Replace the key, then remove the code that wrote it out.',
  },
  'rate-limit-pressure': {
    watcher: 'log',
    title: 'One address keeps hitting rate limits',
    meaning:
      'One address was told to slow down 300 times within 10 minutes. The limits are doing their job, but someone is pushing hard against them. A flood on the sign-in page has its own alert and is not counted here.',
    falsePositives:
      'A broken script or page of ours that retries without waiting. Many people behind one shared office address.',
    check:
      'Open the rate-limit view and see which budget it spends: sign-up, chat, payments or general pages.',
    escalate:
      'When it spends the sign-up or payment budget, or the site slows down for others. Block the address.',
  },
  'fake-crawler-flood': {
    watcher: 'log',
    title: 'One address keeps posing as a search crawler',
    meaning:
      'One address sent 20 requests within an hour claiming to be a search engine crawler, from an address that engine does not use. The web server refuses each of them.',
    falsePositives:
      'A search engine that started using a new address range before our list was refreshed.',
    check:
      'See which crawler it claimed to be, and whether the list of crawler addresses was refreshed recently.',
    escalate:
      'When the claimed engine really did add that range (refresh the list), or when the same address also attacks.',
  },
  'account-sign-in-failures': {
    watcher: 'log',
    title: 'Many failed sign-ins for one account',
    meaning:
      'One account had 10 failed sign-ins within 15 minutes, counted across all addresses. Someone may be guessing its password from many places.',
    falsePositives: 'The owner forgot the password. A program of theirs retrying an old one.',
    check: 'Open the account view and see how many different addresses the failures came from.',
    escalate:
      'When the failures come from many addresses, or the account is an administrator. Ask the owner to change the password.',
  },
  'account-sign-in-after-failures': {
    watcher: 'log',
    title: 'A sign-in to an account worked after many failures',
    meaning:
      'An account had 10 or more failed sign-ins within 15 minutes and then one succeeded. A guessed password looks exactly like this.',
    falsePositives: 'The owner who remembered the password after several tries.',
    check:
      'Compare the address that succeeded with the ones that failed. Ask the owner whether it was them.',
    escalate:
      'When the owner did not do it. Sign the account out everywhere and have the password changed.',
  },
  'session-changed': {
    watcher: 'log',
    title: 'A signed-in session moved to another device or country',
    meaning:
      'A session that was already signed in was used again from a different browser or system, or from a different country. A stolen sign-in cookie looks like this. A changed address alone is shown in the session view but raises no alert.',
    falsePositives:
      'A VPN being switched on, travel, or a phone browser set to ask for the desktop site.',
    check:
      'Compare the old and new place and program in the session view, and ask the owner whether it was them.',
    escalate:
      'When both the program and the address changed and the owner did not do it. End their sessions and have the password changed.',
  },
  'egress-after-attack': {
    watcher: 'network',
    title: 'A service contacted a new host right after an attack',
    meaning:
      'A service that should not reach the internet connected to an address it never reached before, within 10 minutes of an attack request that got through to a service. A successful break-in often calls home like this.',
    falsePositives:
      'A new outside dependency added by a deploy while a scanner happened to be running.',
    check:
      'Find out who owns the address, what the service logged at that moment, and what the attack request asked for.',
    escalate:
      'Unless you know why the service must reach that host: cut its network access, keep its logs and replace its keys.',
  },
};
