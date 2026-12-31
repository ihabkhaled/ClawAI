# Auth Database Schema (claw_auth)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-auth-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

PostgreSQL database for the auth service (port 5441). Manages users, sessions, and system settings.

---

## Connection

```
Database: claw_auth
Port: 5441 (host) / 5432 (container)
URL: postgresql://claw:claw_secret@pg-auth:5432/claw_auth?schema=public
Prisma contract: apps/claw-auth-service/prisma/contract.prisma
```

---

## Tables

### users

Stores all user accounts.

| Column                    | Type                     | Nullable | Default   | Constraints | Description                                         |
| ------------------------- | ------------------------ | -------- | --------- | ----------- | --------------------------------------------------- |
| id                        | String (CUID)            | NO       | `cuid()`  | PK          | Unique user identifier                              |
| email                     | String                   | NO       | -         | UNIQUE      | User email address                                  |
| username                  | String                   | NO       | -         | UNIQUE      | Display username                                    |
| password_hash             | String                   | NO       | -         | -           | Argon2 hashed password                              |
| role                      | UserRole enum            | NO       | `VIEWER`  | -           | ADMIN, OPERATOR, VIEWER                             |
| status                    | UserStatus enum          | NO       | `PENDING` | -           | ACTIVE, SUSPENDED, PENDING                          |
| must_change_password      | Boolean                  | NO       | `false`   | -           | Force password change on login                      |
| language_preference       | UserLanguagePreference   | NO       | `EN`      | -           | EN, AR, FR, IT, DE, ES, RU, PT                      |
| appearance_preference     | UserAppearancePreference | NO       | `SYSTEM`  | -           | SYSTEM, LIGHT, DARK                                 |
| registration_ip           | VarChar(45)              | YES      | -         | -           | Sign-up IP, admin-only personal data (ADR-200)      |
| registration_country_code | VarChar(2)               | YES      | -         | -           | Offline country of that IP                          |
| last_seen_at              | DateTime                 | YES      | -         | idx         | Presence, written at most once a minute             |
| banned_at                 | DateTime                 | YES      | -         | -           | Set while banned; with banned_until NULL = lifetime |
| banned_until              | DateTime                 | YES      | -         | idx         | End of a timed ban                                  |
| ban_reason                | VarChar(500)             | YES      | -         | -           | Admin note, never sent to the user                  |
| banned_by_user_id         | String                   | YES      | -         | -           | Acting administrator                                |
| created_at                | DateTime                 | NO       | `now()`   | -           | Account creation timestamp                          |
| updated_at                | DateTime                 | NO       | auto      | -           | Last update timestamp                               |

**Indexes**:

- `email` — fast lookup by email (login)
- `status` — filter users by status

**Relations**:

- `sessions` — one-to-many with Session (cascade delete)

### sessions

Stores active refresh tokens for JWT rotation.

| Column        | Type          | Nullable | Default  | Constraints    | Description                |
| ------------- | ------------- | -------- | -------- | -------------- | -------------------------- |
| id            | String (CUID) | NO       | `cuid()` | PK             | Session identifier         |
| user_id       | String        | NO       | -        | FK -> users.id | Owning user                |
| refresh_token | String        | NO       | -        | UNIQUE         | Hashed refresh token       |
| expires_at    | DateTime      | NO       | -        | -              | Token expiration time      |
| created_at    | DateTime      | NO       | `now()`  | -              | Session creation timestamp |

**Indexes**:

- `user_id` — find sessions by user (logout/cleanup)
- `expires_at` — find expired sessions for cleanup

**Cascade**: Deleting a User deletes all their Sessions.

### system_settings

Key-value store for global system configuration.

| Column     | Type          | Nullable | Default  | Constraints | Description                 |
| ---------- | ------------- | -------- | -------- | ----------- | --------------------------- |
| id         | String (CUID) | NO       | `cuid()` | PK          | Setting identifier          |
| key        | String        | NO       | -        | UNIQUE      | Setting key name            |
| value      | String        | NO       | -        | -           | Setting value (JSON string) |
| updated_at | DateTime      | NO       | auto     | -           | Last update timestamp       |

**Indexes**:

- `key` — fast lookup by setting name

---

### plans (trial columns)

| Column                | Type    | Notes                                                                                                                                                    |
| --------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `is_trial`            | boolean | Once-per-account timed access (the Free plan).                                                                                                           |
| `trial_duration_days` | integer | Trial length, set per plan. CHECK `plans_trial_duration_check`: 1 to 3650 when `is_trial`, `NULL` otherwise. Seeded as 30; never overwritten on re-seed. |

`plan_trial_redemptions` is one row per user for life (`user_id` unique). An admin
Free-for-N-days grant updates it to point at the new assignment instead of adding a row.
See `docs/13-adr/adr-140-dynamic-trial-length.md`.

### plans (free credit-connector allowance, ADR-142)

| Column                                     | Type    | Notes                                                                                                                                                                                                                                                   |
| ------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `credit_connector_free_requests_per_month` | integer | Free requests per UTC month, one total across all credit connectors. `NULL` = unlimited, `0` = none (default). CHECK `>= 0` when set. Seeded Free = 10, every other plan 0; never overwritten on re-seed. Production gives Free 1 (checked 2026-12-24). |

### plans (plugins, plugins-and-mcp-design.md section 5)

| Column                     | Type    | Notes                                                                                                                                                          |
| -------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allow_plugins`            | boolean | `NOT NULL DEFAULT true`: on for every plan, Free included.                                                                                                     |
| `max_installed_plugins`    | integer | Installs. `NULL` = unlimited, `0` = disabled, default 5.                                                                                                       |
| `max_user_mcp_servers`     | integer | Own MCP servers. `NULL` = unlimited, `0` = disabled, default 0.                                                                                                |
| `max_plugin_calls_per_day` | integer | Plugin tool calls per UTC day. `NULL` = unlimited, `0` = disabled, default 20. The `plan_feature_rules` row for `PLUGIN_CALLS` (window `DAY`) derives from it. |

Migrations `20261013100000_add_plugins_plan_gate`, `20261013120000_add_plugin_calls_feature` (the `PlanFeatureKey` value) and
`20261013120100_plugin_calls_plan_limits`.

### plan_feature_rules (daily file counts, 2026-12-22)

`FILE_TRANSFORM` joins `PlanFeatureKey` (migration `20261222100000_add_file_transform_feature`, the enum value alone), and
`20261222100100_plan_file_transform_allowance` writes one `LIMITED` / `DAY` row for every existing plan: Free 20, Starter 60,
Plus 150, Pro 500, Team, Scale and Unlimited 2000, any other plan 20. `ON CONFLICT DO NOTHING`: an existing rule is never rewritten.

**Going back one release needs nothing:** the enum value is in the release before the rows, so that image reads them. **Going back to
before `20261222100000` (Prisma 7 releases, only on a database Prisma 8 has not signed):** the older Prisma client refuses a value it does not know
(`Value 'FILE_TRANSFORM' not found in enum`), so no plan can be read at all, and the administrators' usage page fails. The deployer names the file and does not run it: as
soon as the older image is up, run `scripts/rollback/20261222100100_plan_file_transform_allowance.sql`
([commands](../11-runbooks/runbook-convert-worker.md#rollback)). It moves the rules and the usage rows with the new value to
`rolled_back_plan_feature_rules` and `rolled_back_feature_usage_records` and forgets the second migration. The next release runs
that migration again, which puts them back (edited numbers and today's counts too) and drops the two tables.

### feature_usage_records (leases and release reasons, 2026-12-22)

Migration `20261222130000_feature_hold_lease_and_release_reason` adds three nullable columns: `release_reason` (`HANDED_OVER` or
`CANCELLED`, which also stands for a run the platform had no room for; null on a released row means the work failed), `lease_owner` and `lease_expires_at` (who runs a file job, and until when
it is taken to be alive). Existing rows keep null. An older image ignores the columns, so a rollback needs no script for them.

### token_call_charges and the file-try refund columns (ADR-319, 2026-12-23)

Migration `20261223100000_file_try_token_refund`, additive, no enum value (an older image reads every row).

- `token_call_charges`: one row per model call of a file try, written by `finalize` when the call carries a `chargeId`
  (`filetry:<userMessageId>:<regenerateCounter>:<tag>`). Columns: `id`, `user_id`, `charge_id` (VARCHAR 200), `input_tokens`, `output_tokens`,
  `total_tokens`, `ledger_date`, `day_key`, `week_key`, `month_key` (the windows the tokens were counted in), `created_at`, `refunded_at` (NULL until refunded;
  set once by a conditional update). Indexes `(user_id, charge_id)` and `(created_at)`.
- `token_usage_ledger.refunded_tokens` (INT, default 0): tokens given back that day. `total_tokens` stays the net figure.
- `feature_usage_records`: `release_code` (TEXT, how the try ended), `try_refund_state` (TEXT: `PENDING`, `DONE`, `CAPPED`, `NOT_OWED`),
  `try_refund_at`, `try_refund_attempts`; index `(try_refund_state, released_at)` for the sweeper.

### credit_free_allowance_usage

> Amended 2026-10-02: `provider` is always `'*'` (one total per user per month across all credit connectors). Migration `20261002120000_free_allowance_single_total` folds old per-provider rows into it.

One row per `(user_id, provider, period_key)` (unique): `used_count` is how many free
requests that user spent on that provider (upper-cased) in that UTC month (`YYYY-MM`).
Incremented only by one guarded upsert (`... WHERE used_count < limit`), decremented
(floor 0) when a call is released. `weighted_usage_records.is_free_allowance` flags the
reservation row, and the `CreditLedgerKind` enum gains `FREE_ALLOWANCE` (zero-amount rows).
See `docs/13-adr/adr-142-free-allowance-on-credit-connectors.md`.

## Enums

### UserRole

```
ADMIN     — Full access to all features and admin panel
OPERATOR  — Can manage connectors, view logs, moderate
VIEWER    — Basic chat access, view own data only
```

### UserStatus

```
ACTIVE    — Normal active account
SUSPENDED — Deactivated by admin (cannot login)
PENDING   — Awaiting activation
```

### UserLanguagePreference

```
EN, AR, FR, IT, DE, ES, RU, PT
```

### UserAppearancePreference

```
SYSTEM — Follow OS dark/light mode
LIGHT  — Always light mode
DARK   — Always dark mode
```

---

## Seed Data

The auth service seeds a default admin user on first startup:

```
email: ${ADMIN_EMAIL}        (default: admin@claw.local)
username: ${ADMIN_USERNAME}  (default: claw-admin)
password: ${ADMIN_PASSWORD}  (required, no default; 12+ characters)
role: ADMIN
status: ACTIVE
```

---

## Security Notes

- Passwords hashed with Argon2 (not bcrypt)
- Refresh tokens are stored only as an HMAC-SHA256 digest (`sessions.refresh_token_hash`), never the token, and rotate on each refresh; a replay after the 30 s grace revokes the whole family (ADR-106)
- Expired sessions should be cleaned up periodically
- Password hash is never exposed in API responses (SafeUser type omits it)

### user_notifications

One notification for one user (ADR-164). `user_id` (FK users, cascade), `kind`, `link` (portal path, max 300), `params` (JSON of short strings), `dedupe_key` (max 200), `read_at`, `created_at`. Unique `(user_id, dedupe_key)` is the idempotency ledger; indexes on `(user_id, created_at desc)` and `(user_id, read_at)`.

### user_notification_preferences

One row per user, created on first change: `in_app_enabled` (default true), `email_enabled` (default true), `push_enabled` (default false), `updated_at`. No row means those defaults.

### push_subscriptions

One row per browser that agreed to Web Push (ADR-166). `endpoint` unique (varchar 1000, treated as a credential), `p256dh` and `auth` are the browser's public keys, `last_used_at` set on a successful send. FK `user_id` to `users`, cascade delete. Max 10 per user, enforced in the service.

### sessions: origin and termination columns (ADR-204)

All nullable, no backfill (old rows read as unknown). A login is a `family_id`; every row of a family carries the
**login's** origin, copied on each rotation.

| Column                  | Type         | Meaning                                                                                                                                                      |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ip_address`            | VarChar(45)  | Client address of the login (trusted-proxy rule). Personal data, admin-only                                                                                  |
| `country_code`          | VarChar(2)   | Offline GeoIP country of that address                                                                                                                        |
| `user_agent`            | VarChar(512) | Raw agent, control characters removed                                                                                                                        |
| `os`, `browser`         | VarChar(64)  | Parsed labels, e.g. `Windows`, `Chrome 130`                                                                                                                  |
| `device_kind`           | VarChar(16)  | DESKTOP, MOBILE, TABLET, TOOL, UNKNOWN                                                                                                                       |
| `terminated_at`         | DateTime     | Set with `revoked_at` when closed on purpose                                                                                                                 |
| `terminated_by_user_id` | String       | The administrator, null for self-service or automatic closes                                                                                                 |
| `termination_reason`    | VarChar(32)  | USER_LOGOUT, ADMIN_TERMINATED, ADMIN_TERMINATED_ALL, GLOBAL_TERMINATION, TOKEN_REUSE, ACCOUNT_BANNED, PASSWORD_CHANGED, ACCOUNT_DEACTIVATED, ACCOUNT_CHANGED |

Indexes added: `(user_id, family_id, created_at DESC)`, `(revoked_at, expires_at)`. State shown to admins is derived:
revoked => TERMINATED, past `expires_at` => EXPIRED, else ACTIVE.

### session_admin_audit

One row per admin session action: `actor_user_id`, `action` (SESSION_TERMINATE_ONE, SESSION_TERMINATE_ALL_FOR_USER,
SESSION_CLEAR_ONE_LOG, SESSION_CLEAR_USER_LOGS, SESSION_GLOBAL_TERMINATE_ALL, SESSION_GLOBAL_CLEAR_LOGS,
SESSION_GLOBAL_PASSWORD_FAILED), `target_user_id` (null for system-wide), `family_count`, `row_count`, `created_at`.
Counts only: never a token, hash, password or address.

### abuse_signals (ADR-233)

Evidence about an AUTHENTICATED account, one row per (account, code, minute): `user_id` (FK users, cascade), `code`
(VarChar 40: RATE_LIMIT_TRIPPED, FORBIDDEN_PROBE, SSRF_REFUSED, TOKEN_REUSE, BANNED_DEVICE_SIGNIN), `source`
(VarChar 40, the reporting path), `count` (the Redis window count when the bucket was stored; a snapshot, SET not
added), `counted` (false = evidence only, can never suspend), `bucket_start`, `created_at`, `updated_at`. Unique
`(user_id, code, bucket_start)`; indexes `(user_id, created_at)` and `(created_at)`. Written at most once a minute per
(account, code), plus the exact crossing of a threshold. Holds no token, address, fingerprint or credential. Rows whose
`created_at` is older than `security.abuse.signalRetentionDays` (default 90, `0` = keep for ever) are deleted every
6 hours in batches of 1,000, through the `(created_at)` index, by one replica at a time (ADR-233 amendment).

### abuse_suspensions (ADR-233)

The audit trail of an automatic suspension: `user_id` (FK users, cascade), `level` (1 = 1 h, 2 = 24 h, 3 = 7 d by
default), `reason_code` (the signal code that crossed), `evidence` (JSONB: counts per counted code, nothing else),
`started_at`, `ends_at`, `lifted_at` and `lifted_by_user_id` (set when an administrator unbans early), `created_at`.
Index `(user_id, started_at)`. The block itself is the ordinary ban on `users` (`banned_at`, `banned_until`,
`ban_reason = 'AUTO_ABUSE:<code>'`, `banned_by_user_id = NULL`), written in the same transaction. A suspension counts
towards the next rung only while it is un-lifted and inside `security.abuse.escalationWindowDays`.

### banned_device_marks (ADR-233)

The peppered device hashes of a permanently banned account: `hash_kind` (FINGERPRINT or DEVICE_ID), `hash_value`
(VarChar 64, the same HMACs as `user_devices`), `source_user_id` (**no foreign key**: deleting the account must not free
its device), `reason_code` (ADMIN_LIFETIME_BAN, BACKFILL_LIFETIME_BAN), `created_at`, `lifted_at`. Unique
`(hash_kind, hash_value, source_user_id)`; indexes `(hash_value)` and `(source_user_id)`. A mark is active while
`lifted_at` is null; unbanning the source account lifts its marks. Migration
`20261128120000_abuse_auto_suspension_and_banned_devices` (additive, idempotent); the `abuse-defense` seeder v1 backfills
accounts already banned for life.

### user_client_presence and client columns (ADR-238, 2026-11-30)

Migrations `20261130090000_add_cli_unknown_session_client_kinds` (adds `CLI` and `UNKNOWN` to `SessionClientKind`)
and `20261130090100_add_client_presence_and_usage_client` (both additive and idempotent, no backfill).

| Table / column                       | Type                             | Notes                                                        |
| ------------------------------------ | -------------------------------- | ------------------------------------------------------------ |
| `user_client_presence.user_id`       | TEXT, FK users ON DELETE CASCADE | primary key with `client`; deleted with the account          |
| `user_client_presence.client`        | `SessionClientKind`              | `WEB`, `VSCODE`, `CLI` or `UNKNOWN`                          |
| `user_client_presence.last_seen_at`  | TIMESTAMP(3)                     | written at most once per 60 s per pair; index (client, time) |
| `weighted_usage_records.client_kind` | `SessionClientKind`, NULL        | NULL = unknown (every older row)                             |
| `sessions.client_kind`               | `SessionClientKind`              | a silent sign-in is now `UNKNOWN`, not `WEB`                 |

The column is a label for statistics only. Rollback: an older auth image cannot read a row holding `CLI` or
`UNKNOWN`; rewrite or revoke those sessions first.

## Unbilled thinking records (2026-12-03, ADR-267)

Since [ADR-357](../13-adr/adr-357-the-user-pays-for-thinking-once-on-every-provider.md)
new rows hold only the thinking of calls that gave no answer, and the research gate's calls.
Migration `20261203120000_add_unbilled_thinking_records` (additive and idempotent, no backfill). Written only by
`UnbilledThinkingRepository`; never read by quota, credit, billing or statistics code. No foreign key to `users`.

| Column                     | Type              | Notes                                       |
| -------------------------- | ----------------- | ------------------------------------------- |
| `id`                       | TEXT, primary key |                                             |
| `user_id`                  | TEXT              | index (`user_id`, `created_at`)             |
| `provider`, `model`        | TEXT              |                                             |
| `thinking_tokens`          | INTEGER           | spent by the provider, billed to nobody     |
| `estimated_cost_micro_usd` | BIGINT, NULL      | NULL = the model has no published price     |
| `context`                  | TEXT              | ledger context or internal-generate surface |
| `answered`                 | BOOLEAN           | false when the call failed                  |
| `created_at`               | TIMESTAMP(3)      | indexed                                     |

## Media margin and late settles (2026-12-24)

Two migrations, both additive and idempotent, no backfill. Older rows keep NULL in the new columns.

### weighted_usage_records: margin columns

Migration `20261224130000_media_margin_columns`.

| Column                                     | Type          | Notes                                                                                                  |
| ------------------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------ |
| `weighted_usage_records.media_margin_bps`  | INTEGER, NULL | Margin applied to this row in basis points; set only for pictures, filmed video and music (2000 = 20%) |
| `weighted_usage_records.charged_micro_usd` | BIGINT, NULL  | What the user was charged; `actual_cost_micro_usd` stays the vendor cost                               |

The margin is added in auth-service only (setting `auth.mediaMarginBps`, 0 to 10,000, default 2000). Chat tokens, voice, reading speech and vendor tool calls never carry it.

### credit_late_settles

Migration `20261224120000_credit_late_settles`. A settle that arrives after the credit sweeper already released the hold (`PAYG_RESERVATION_TTL_MS`, 15 minutes) is kept here and booked later instead of being lost.

| Column                                                         | Type               | Notes                                                      |
| -------------------------------------------------------------- | ------------------ | ---------------------------------------------------------- |
| `id`                                                           | TEXT, primary key  |                                                            |
| `reservation_id`                                               | TEXT, unique       | the hold that was already released                         |
| `user_id`                                                      | TEXT               | index                                                      |
| `state`                                                        | TEXT               | `PENDING` (default), `BOOKED`, `SHORT` (text, not an enum) |
| `actual_micro_usd`, `charged_micro_usd`, `shortfall_micro_usd` | BIGINT             | shortfall is what the wallet could not cover               |
| `attempts`, `last_error_code`                                  | INTEGER, TEXT NULL |                                                            |
| `created_at`, `updated_at`, `booked_at`                        | TIMESTAMP(3)       | index (`state`, `created_at`)                              |

Read it in the admin dashboard route `GET /api/v1/admin/credit/late-settles` (permission `ADMIN_CREDIT_MANAGE`). Rollback: an older auth image ignores both the table and the columns.

## user_deletion_outbox_events (ADR-266, ADR-293)

One row per deleted account: `event_id` (unique), `user_id` and `user_id_digest` (both nulled after the last delivery), `deleted_at`,
`status` (`PENDING`, `PUBLISHING`, `PUBLISHED`), `round` (0, 1, 2: which delivery of the same event is next, migration
`20261212110000`), `attempts`, `last_error_code`, `available_at` (round 1 = `deleted_at` + 1 h, round 2 = + 24 h), `published_at`.
Written in the same transaction as the user delete.

### What survives a deleted account (ADR-293)

No foreign key reaches these tables, so `UserErasureRepository` handles them: `token_usage_ledger`, `token_call_charges`, `feature_usage_records`,
`entitlement_inbox_events`, `credit_free_allowance_usage`, `plan_retirement_migrations` are deleted; `weighted_usage_records`,
`unbilled_thinking_records`, `user_credit_wallets`, `credit_ledger_entries` (user and actor), `session_admin_audit`,
`banned_device_marks` are kept with `user_id` replaced by `deleted:<random uuid>`. Everything with a cascading foreign key to
`users` is deleted with the user.

## price_change_notices (2026-12-25)

Migration `20261225060000_price_change_notices`, additive. One row per price change email: `user_id`,
`assignment_id`, `old_price_version_id`, `new_price_version_id`, both amounts in minor units, `currency`,
`period_end`, `status` (`SENDING`, `SENT`, `FAILED`), `attempts`, `failure_code`, `sent_at`, `created_at`.
No address and no text. Unique (`user_id`, `new_price_version_id`) and (`user_id`, `period_end`,
`new_amount_minor`). No foreign key, so account deletion removes the rows (`UserErasureRepository`).
Rollback: an older auth image ignores the table.

Migration `20261225070000_price_change_notice_attempted_at` (additive) adds `attempted_at`, the time of the last
claimed try. Retry spacing and the age of a stuck row are measured from it.

## `banned_device_marks`: `expires_at` and the `ATTACK_BLOCK` reason (2026-12-28)

A nullable `expires_at` column is added to `banned_device_marks`, plus a new value in the reason set: `ATTACK_BLOCK`.
A mark with `expires_at` in the past is spent and no longer refuses anything; `NULL` keeps the old meaning, a mark
that never expires. The new reason refuses sign-in (after the password check, never for an administrator) and sign-up while unexpired, with the
same generic refusal as a lifetime ban; lifetime-ban marks still only flag existing accounts, never refuse sign-in.
Unbanning the source account lifts its marks (`lifted_at`), as before. The unique key now includes `reason_code`,
so an attack block and a lifetime ban of one device are separate rows and neither overwrites the other. The security watchdog writes `ATTACK_BLOCK` through `internal/abuse/attack-block` and lifts it through `attack-unblock`. The migration adds a column and swaps the unique index; an older auth image ignores the column and the reason value.

## Plan affordability overrides (2026-12-30)

`plans.affordability_show` and `plans.affordability_hide` (`TEXT[]`, default empty, additive): a cost class name or
`PROVIDER/bare-model` an administrator forces to show or hide (ADR-350).
