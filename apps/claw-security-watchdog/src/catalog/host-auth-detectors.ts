import type { DetectorCatalogEntry } from './detector-catalog.types';

/** Sign-ins, privileges, accounts and log integrity on the server itself. */
export const HOST_AUTH_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'auth-failure-burst': {
    watcher: 'log, db-mongo',
    title: 'Many failed sign-ins in a short time',
    meaning:
      'One source failed to sign in 5 or more times within a minute, either to the server or to the Mongo database.',
    falsePositives: 'A script or service using an old password. A person mistyping several times.',
    check:
      'Look at the source address and the account names tried. See whether any attempt then succeeded.',
    escalate:
      'When a success follows, or the source is inside your own network and should know the password.',
  },
  'auth-failure-burst-then-success': {
    watcher: 'log',
    title: 'A sign-in worked after many failures',
    meaning:
      'The server log shows a successful sign-in from a source that had just failed 5 or more times within a minute. A password may have been guessed.',
    falsePositives: 'A person who mistyped their password several times and then got it right.',
    check: 'Find the account that signed in and ask its owner. Read what that session did.',
    escalate:
      'Unless the owner confirms it. End the session, change the password and look for new accounts or keys.',
  },
  'auth-compromise-ssh-root': {
    watcher: 'log',
    title: 'Someone signed in to the server as root',
    meaning: 'A remote (SSH) sign-in as root, the all-powerful account, succeeded.',
    falsePositives: 'An administrator or a hosting provider tool signing in as root on purpose.',
    check:
      'Look at the source address and time. Ask the team and the hosting provider whether it was them.',
    escalate: 'Immediately if nobody claims it. Assume the whole server is taken over.',
  },
  'auth-compromise-ssh-user': {
    watcher: 'log',
    title: 'An unapproved account signed in to the server',
    meaning: 'A remote (SSH) sign-in succeeded for an account that is not on the allowed list.',
    falsePositives: 'A new team member or a new deploy account that was not added to the list.',
    check: 'Confirm who owns the account and who created it.',
    escalate: 'Immediately if nobody claims it. Disable the account and look at what it ran.',
  },
  'auth-ssh-new-source': {
    watcher: 'log',
    title: 'A server sign-in from a new address',
    meaning:
      'An allowed account signed in to the server from an address never seen for it before. The first hour after the very first start is learned silently.',
    falsePositives:
      'Working from home or travelling. A changed home internet address. A new build runner.',
    check: 'Ask the account owner whether they signed in from that address at that time.',
    escalate: 'When the owner says no. Remove their server key and treat the account as stolen.',
  },
  'host-ssh-login': {
    watcher: 'host',
    title: 'A signed-in session from a new source',
    meaning:
      'The list of people currently signed in to the server shows a user and source never seen before.',
    falsePositives:
      'A team member connecting from a new network, or someone using the server console.',
    check: 'Ask that user whether it was them.',
    escalate: 'When nobody claims the session.',
  },
  'auth-sudoers-edit': {
    watcher: 'log',
    title: 'The rules for administrator rights were edited',
    meaning:
      'Someone used sudo to open or change the sudoers file, which decides who may act as administrator.',
    falsePositives: 'Planned server setup or an administrator adding a deploy rule.',
    check: 'Ask the named user what they changed. Read the current sudoers files.',
    escalate: 'Immediately if the change was not planned.',
  },
  'auth-sudo-root-shell': {
    watcher: 'log',
    title: 'A root command shell was opened',
    meaning: 'A user used sudo to start a shell with full administrator rights.',
    falsePositives: 'Normal maintenance by an administrator.',
    check: 'Confirm the user was doing maintenance at that time.',
    escalate: 'When the user was not working then, or the account should not have these rights.',
  },
  'auth-su-root': {
    watcher: 'log',
    title: 'A user switched to the root account',
    meaning: 'The su command was used to become root.',
    falsePositives: 'Normal maintenance, or a setup script.',
    check: 'Confirm who did it and why.',
    escalate: 'When nobody expected it.',
  },
  'auth-sudo-unexpected-user': {
    watcher: 'log',
    title: 'An unapproved user ran an administrator command',
    meaning: 'sudo was used by an account that is not on the allowed list.',
    falsePositives: 'A new administrator or a system tool that was not added to the list.',
    check: 'Look at the user and the command name in the alert.',
    escalate: 'When you do not know the account, or the command changes users, services or files.',
  },
  'auth-sudo-failure-burst': {
    watcher: 'log',
    title: 'Repeated wrong administrator password',
    meaning: 'One user failed the sudo password 3 or more times within 5 minutes.',
    falsePositives: 'A person mistyping, or a script that expects sudo without a password.',
    check: 'Ask the user whether it was them.',
    escalate: 'When it was not them. Someone may be using their account and guessing the password.',
  },
  'auth-sudo-ambiguous-line': {
    watcher: 'log',
    title: 'A suspicious-looking sudo log line',
    meaning:
      'One sudo log line repeats the command or user field. Someone may have typed text that imitates a log entry to hide what really ran.',
    falsePositives: 'A real command whose arguments happen to contain those words.',
    check: 'Read the full line in the server auth log.',
    escalate: 'When you cannot explain the command.',
  },
  'auth-root-session-unexpected': {
    watcher: 'log',
    title: 'An unapproved user opened a root session',
    meaning:
      'A session with full administrator rights was opened by an account not on the allowed list.',
    falsePositives: 'A system job or a new administrator account missing from the list.',
    check: 'Find out which account or job it was.',
    escalate: 'When you cannot explain it.',
  },
  'auth-cron-edit': {
    watcher: 'log',
    title: 'Scheduled tasks were changed',
    meaning:
      'A user changed their list of scheduled tasks (crontab). Attackers use these to keep access.',
    falsePositives: 'Planned maintenance, a backup job or a deployment script.',
    check: 'List that user scheduled tasks and read each one.',
    escalate: 'When a task downloads or runs something you do not recognise.',
  },
  'auth-new-user': {
    watcher: 'log',
    title: 'A new server account was created',
    meaning: 'A user account was added on the server.',
    falsePositives:
      'Installing software that creates its own service account. A planned new team member.',
    check: 'Find out who created it and what rights it has.',
    escalate: 'When nobody created it on purpose. Disable the account.',
  },
  'auth-new-group': {
    watcher: 'log',
    title: 'A new server group was created',
    meaning: 'A user group was added on the server.',
    falsePositives: 'Installing or updating software.',
    check: 'See whether a package was installed at that time.',
    escalate: 'When it matches no installation or planned change.',
  },
  'auth-user-modified': {
    watcher: 'log',
    title: 'A server account was changed',
    meaning: 'The settings of a user account were changed, for example its groups or home folder.',
    falsePositives: 'Software updates or planned account maintenance.',
    check: 'Look at which account changed and whether it gained administrator rights.',
    escalate: 'When it gained rights and nobody planned that.',
  },
  'auth-group-modified': {
    watcher: 'log',
    title: 'A server group was changed',
    meaning: 'A user group was changed, for example a member was added.',
    falsePositives: 'Software installation or planned access changes.',
    check: 'Look at the group. The sudo and docker groups give full control.',
    escalate: 'When someone was added to a powerful group without a reason.',
  },
  'auth-user-deleted': {
    watcher: 'log',
    title: 'A server account was deleted',
    meaning: 'A user account was removed from the server.',
    falsePositives: 'Offboarding a team member or removing software.',
    check: 'Confirm who removed it and why.',
    escalate: 'When nobody planned it. It can be an attacker cleaning up.',
  },
  'auth-password-changed': {
    watcher: 'log',
    title: 'A server password was changed',
    meaning: 'The password of a server account was changed.',
    falsePositives: 'A user changing their own password, or a planned rotation.',
    check: 'Ask the account owner whether they changed it.',
    escalate: 'When they did not.',
  },
  'auth-shell-changed': {
    watcher: 'log',
    title: 'A login shell was changed',
    meaning:
      'The program an account starts at sign-in was changed. This can turn a service account into a usable one.',
    falsePositives: 'A user choosing a different shell, or a software update.',
    check: 'Look at which account changed and what the new shell is.',
    escalate: 'When a service account gained a working shell.',
  },
  'log-tamper-multi-signal': {
    watcher: 'log',
    title: 'A log file shows several signs of tampering',
    meaning:
      'Within 15 minutes one log file showed two or more different signs: a long gap, time going backwards, or the file getting smaller. Someone may be hiding their tracks.',
    falsePositives:
      'Log rotation that cuts the file in place on a quiet server. A server clock correction.',
    check: 'Open the file around that time. Check whether log rotation or a restart happened then.',
    escalate: 'When no rotation, restart or clock change explains it.',
  },
  'log-tamper-log-gap': {
    watcher: 'log',
    title: 'A long silence in a log file',
    meaning: 'More than 15 minutes passed between two lines of the same log file.',
    falsePositives: 'A quiet night, a service with little traffic, or planned downtime.',
    check: 'See whether the service was running and had traffic during the gap.',
    escalate: 'When the service was busy but wrote nothing.',
  },
  'log-tamper-log-truncation': {
    watcher: 'log',
    title: 'A log file got smaller',
    meaning: 'A log file shrank between two reads, so content was removed or the file was emptied.',
    falsePositives: 'Normal log rotation that empties the file in place.',
    check: 'Check the rotation schedule and look for the older copy of the file.',
    escalate: 'When no rotation ran and no copy holds the missing lines.',
  },
  'log-tamper-out-of-order-timestamp': {
    watcher: 'log',
    title: 'Log time went backwards',
    meaning: 'A log line is more than 2 seconds older than the line before it.',
    falsePositives:
      'Several processes writing to one file, a slow write or a server clock correction.',
    check: 'Read the lines around it and see whether they look inserted.',
    escalate: 'When it comes with a gap or a smaller file, or the lines look edited.',
  },
  'log-chain-broken': {
    watcher: 'network',
    title: 'The watchdog record of events was altered',
    meaning:
      'The watchdog keeps its records linked so that any edit or deletion shows. That link check now fails.',
    falsePositives:
      'Restoring the database from a backup, or a manual cleanup of watchdog records.',
    check:
      'Read the reason in the alert. Ask whether anyone restored or edited the watchdog database.',
    escalate: 'Always, unless a team member can show they did it. Someone may be erasing evidence.',
  },
  'log-input-lost': {
    watcher: 'log',
    title: 'A log the watchdog was reading is gone',
    meaning:
      'A log source that could be read before can no longer be read. The watchdog is blind to it until it returns.',
    falsePositives: 'Log rotation caught halfway, or a permission change during a deployment.',
    check: 'Check that the file exists and who may read it.',
    escalate: 'When it does not come back, or the file was deleted or locked by someone unknown.',
  },
  'watchdog-admin-forged-token': {
    watcher: 'network',
    title: 'Forged sign-in tokens against the watchdog',
    meaning:
      'One address sent several tokens to the watchdog admin API that were not signed by this platform. The watchdog refuses it for an hour (by default); a real admin sign-in is never refused.',
    falsePositives:
      'A browser still holding a token from before the signing secret was changed. It stops after signing in again.',
    check: 'Look at the address and what else it did in the web log.',
    escalate: 'When the address also probes other pages, or it keeps returning after the ban ends.',
  },
  'watchers-silenced': {
    watcher: 'network',
    title: 'Part of the watchdog stopped reporting',
    meaning:
      'One or more watchers stopped sending their sign of life for too long (10 minutes by default). What they watch is not being watched.',
    falsePositives: 'A crash after an update, or a server so overloaded that tasks stall.',
    check: 'The alert names the watchers. Read the watchdog logs and restart it if needed.',
    escalate: 'When a restart does not help, or other alerts suggest someone is on the server.',
  },
};
