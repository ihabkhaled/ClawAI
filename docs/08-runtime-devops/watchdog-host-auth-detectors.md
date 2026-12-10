# Watchdog host-auth detectors

What this is for: what the watchdog reports from the host login log. For developers and the operator.

The log watcher reads the host `auth.log` through the [host collector's copy](watchdog-host-collector.md#the-sign-in-log-copy)
(`/host-collector/auth.log`, `WATCHDOG_OS_AUTH_LOG_PATHS`). Besides the auth-failure burst, it now detects the events below.
Code: `apps/claw-security-watchdog/src/watchers/log/detectors/host-auth.detector.ts`, parser
`parsers/auth-log.parser.ts` (classic syslog and Ubuntu 24.04 ISO timestamps).

| Kind (`rawEvidence.kind`)                                                                                                                          | Severity         | Trigger                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `auth-compromise-ssh-root`                                                                                                                         | confirmed-threat | successful ssh login as root                                                                                              |
| `auth-compromise-ssh-user`                                                                                                                         | confirmed-threat | successful ssh login by a user not in `WATCHDOG_AUTH_ALLOWED_SSH_USERS`                                                   |
| `auth-ssh-new-source`                                                                                                                              | suspicious       | allowed user logs in from a `user@ip` never seen before                                                                   |
| `auth-sudoers-edit`                                                                                                                                | confirmed-threat | sudo `visudo`/`sudoedit` or a command naming `/etc/sudoers`                                                               |
| `auth-sudo-root-shell`                                                                                                                             | suspicious       | sudo to a shell (`bash`, `sh`, `su`, ...) as root                                                                         |
| `auth-sudo-ambiguous-line`                                                                                                                         | suspicious       | a sudo line that repeats `COMMAND=` or `; USER=` (the TTY, PWD and arguments are user-typed, so part of it may be forged) |
| `auth-sudo-unexpected-user`                                                                                                                        | suspicious       | sudo command by a user outside `WATCHDOG_AUTH_ALLOWED_SUDO_USERS`                                                         |
| `auth-sudo-failure-burst`                                                                                                                          | suspicious       | N sudo auth failures by one user in a window, or "user NOT in sudoers"                                                    |
| `auth-root-session-unexpected`                                                                                                                     | suspicious       | sudo/su root session opened by an invoker outside the allowed list                                                        |
| `auth-su-root`                                                                                                                                     | suspicious       | `su` to root                                                                                                              |
| `auth-new-user`, `auth-new-group`, `auth-user-modified`, `auth-group-modified`, `auth-user-deleted`, `auth-password-changed`, `auth-shell-changed` | suspicious       | useradd/usermod/userdel/groupadd/groupmod/groupdel/gpasswd/passwd/chpasswd/chsh                                           |
| `auth-cron-edit`                                                                                                                                   | suspicious       | `crontab` BEGIN EDIT / REPLACE / DELETE                                                                                   |

An ordinary sudo COMMAND by an allowed user is not an event, it only bumps an in-memory counter.
One event per distinct (kind, user, source) per `WATCHDOG_AUTH_DEDUPE_WINDOW_MS`.

Evidence never carries the raw line, a password, or sudo arguments beyond the first token; control
characters are replaced and values are length-capped.

## ssh source baseline

`user@ip` keys are persisted in `watchdog_findings` (`watcher: 'log'`, `kind: 'auth-ssh-source-baseline'`,
marker key `*`), the same pattern as the host watcher's login baseline. First ever start (no marker):
new sources of allowed non-root users are learned silently for `WATCHDOG_AUTH_LEARN_WINDOW_MS`. Root and
non-allowed users alert regardless. After that a new source alerts once and is then learned.

## Environment

| Variable                               | Default             |
| -------------------------------------- | ------------------- |
| `WATCHDOG_AUTH_ALLOWED_SSH_USERS`      | `ihabkhaled,deploy` |
| `WATCHDOG_AUTH_ALLOWED_SUDO_USERS`     | the ssh list        |
| `WATCHDOG_AUTH_DEDUPE_WINDOW_MS`       | `600000`            |
| `WATCHDOG_AUTH_SUDO_FAILURE_THRESHOLD` | `3`                 |
| `WATCHDOG_AUTH_SUDO_FAILURE_WINDOW_MS` | `300000`            |
| `WATCHDOG_AUTH_LEARN_WINDOW_MS`        | `3600000`           |
| `WATCHDOG_AUTH_MAX_KNOWN_SOURCES`      | `500`               |

## Explorer severity

The explorer shows `critical` only for a confirmed-threat whose kind is in `CRITICAL_THREAT_KINDS`
(`src/explorer/severity.constants.ts`). `auth-compromise-ssh-root`, `auth-compromise-ssh-user` and `auth-sudoers-edit`
are in that list.

An ssh failed-login burst (`auth-failure-burst`) carries outcome `refused`; a login that worked after such a burst
(`credential-attack-succeeded`) carries `served`. See [outcome coverage](../04-backend/watchdog-outcome-coverage.md).

## Forged sudo lines (2026-12-06)

The parser takes the first `; COMMAND=` as the command and looks for `/etc/sudoers` in the whole line, so text typed by the user can only add alerts, never hide a sudoers edit. A repeated field raises `auth-sudo-ambiguous-line`.
