# Security Watchdog: which non-HTTP detectors can state an outcome

The `outcome` field (`rawEvidence.outcome`, values in `src/outcome/attack-outcome.constants.ts`) says what
the target answered. HTTP access-log findings derive it from the status line. This page covers the MCP,
Postgres, Redis, Mongo and ssh/auth detectors.

**Who reads it:** a developer adding an outcome to a detector, and an operator asking why a finding has none.

## Rule

An outcome is set only when the data proves it. Five findings are rejected attempts by definition and say
`refused`. Nothing here says `served`: no reader on this page proves that content was returned. A finding
with no outcome means "the data does not say", not "it was safe".

Severity does not change. Only `attack-signature` is graded by outcome (`OUTCOME_GRADED_KINDS`). Alert
dedupe does not change either: these events carry no HTTP method and path, so they are still keyed on
their summary.

"Can fire live" below means: with the readers wired in production today, not with a test fake.

## Web findings that cover many requests

| Kind                                                                                | Outcome                                                                                                           |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `path-sweep`, `slow-scan`, `login-failure-flood`                                    | the answer to the request that crossed the threshold. Having an outcome and a path, they group into campaigns     |
| `traffic-spike`, `error-rate-from-one-source`, `traffic-spike-with-high-error-rate` | the worst of the window: `served` if any request got content, then `server-error`; else the one kind of no it got |
| `internal-path-leak`                                                                | from its status                                                                                                   |

## MCP (`src/watchers/mcp`)

The live feed carries tool invocations (metadata only, arguments always empty) and server registrations.
It carries no connection attempts.

| Kind                           | Outcome                                                          | Why                                                                                                                                                                                                                          | Can fire live                          |
| ------------------------------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `denied-call-burst`            | `refused`, only when every failed call in the window was refused | `DENIED`, `CONSENT_DECLINED`, `CONSENT_TIMEOUT`, `RATE_LIMITED`, `QUOTA_EXCEEDED` and `BLOCKED` stop the call before the tool runs. `ERROR` and `TIMEOUT` may have run it, so one of those in the window removes the outcome | Yes                                    |
| `tool-call-spike`              | none                                                             | Counts every call, successful and refused together                                                                                                                                                                           | Yes                                    |
| `mcp-server-registered`        | none                                                             | A registration, not an attempt that was answered                                                                                                                                                                             | Yes                                    |
| `suspicious-mcp-server`        | none                                                             | Describes the stored server (host, name, registration count)                                                                                                                                                                 | Yes                                    |
| `suspicious-tool-argument`     | none                                                             | Matches argument text                                                                                                                                                                                                        | No: the feed sends `args: {}`          |
| `connection-probing`           | none                                                             | Not set. Its input mixes refusals with timeouts and unreachable hosts                                                                                                                                                        | No: no connection attempts in the feed |
| `unexpected-connection-source` | none                                                             | Not set. One finding kind covers both blocked and successful connections                                                                                                                                                     | No: no connection attempts in the feed |

## Postgres (`src/watchers/db-postgres`)

| Kind                                                                  | Outcome   | Why                                                                                        | Can fire live                                                                                                                              |
| --------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `repeated-auth-failure`                                               | `refused` | Every counted event is a failed login                                                      | No: `PostgresLiveDataSource.pollAuthFailures()` returns nothing. Failed logins are only in the server log, which no watcher reads for this |
| `injection-shaped-query`                                              | none      | `pg_stat_activity` shows the statement was sent, not whether it succeeded or returned rows | Yes                                                                                                                                        |
| `sensitive-table-access`                                              | none      | Same, no result is known                                                                   | No: the live reader sends no table or column names (also off by default)                                                                   |
| `connection-spike`                                                    | none      | A count of connections                                                                     | Yes                                                                                                                                        |
| `long-running-query`                                                  | none      | Still running, no result yet                                                               | Yes                                                                                                                                        |
| `hba-trust`, `hba-weak-method`, `weak-password-hashing`               | none      | Configuration state, no attempt                                                            | Yes (`hba-*` only if the role may read `pg_hba_file_rules`)                                                                                |
| `new-role`, `new-superuser`, `role-privilege-gained`, `new-extension` | none      | A change that already happened, with no request tied to it                                 | Yes                                                                                                                                        |

## Redis (`src/watchers/db-redis-mongo/redis-watcher.ts`)

| Kind                                                      | Outcome   | Why                                                                          | Can fire live                                                                |
| --------------------------------------------------------- | --------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `unauthenticated-access-burst`                            | `refused` | Built from `ACL LOG` entries with reason `auth`: Redis rejected them         | Yes                                                                          |
| `risky-command-from-unexpected-client`                    | none      | `CLIENT LIST` names the last command, not whether it succeeded or was denied | Yes                                                                          |
| `no-authentication`, `new-acl-user`, `acl-user-escalated` | none      | Configuration state                                                          | Yes                                                                          |
| `memory-spike`, `key-count-spike`                         | none      | Statistics                                                                   | Yes                                                                          |
| `internet-exposed`                                        | none      | State, not an attempt                                                        | No: the live reader cannot probe from outside and always reports not exposed |

## Mongo (`src/watchers/db-redis-mongo/mongo-watcher.ts`)

| Kind                                                      | Outcome   | Why                                                                                                    | Can fire live                                                                                                |
| --------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `auth-failure-burst`                                      | `refused` | Every counted event is a failed login                                                                  | No: `MongoLiveDataSource` always sets `authFailure: false`, because `$currentOp` does not show failed logins |
| `unexpected-admin-db-access`                              | none      | The client is authenticated and has an operation on an admin database, but nothing says what came back | Yes                                                                                                          |
| `unusually-large-bulk-read`, `unusually-large-bulk-write` | none      | Taken from a running operation: documents examined is not documents returned or changed                | Yes                                                                                                          |
| `auth-disabled`, `new-user`                               | none      | Configuration state                                                                                    | Yes                                                                                                          |
| `internet-exposed`                                        | none      | State, not an attempt                                                                                  | No: same as Redis                                                                                            |

## ssh and OS auth (`src/watchers/log/detectors/auth-failure-burst.detector.ts`)

| Kind                              | Outcome   | Why                                                                                                          | Can fire live |
| --------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------ | ------------- |
| `auth-failure-burst`              | `refused` | Every counted line is a failed login                                                                         | Yes           |
| `auth-failure-burst-then-success` | none      | A login got through after the failures. It must never read as refused, and what the session did is not known | Yes           |

The other host-auth detectors (`host-auth.detector.ts`) are not covered here and set no outcome.

## Gaps this leaves

- Failed Postgres and Mongo logins are not seen at all in production. The two burst detectors are ready,
  but need a reader of the database server logs.
- MCP connection findings need plugin-service to put connection attempts into the activity feed.
