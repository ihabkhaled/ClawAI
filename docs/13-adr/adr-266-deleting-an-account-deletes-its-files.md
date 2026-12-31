# ADR-266: Deleting an account deletes that user's files

- Status: Accepted (2026-12-03, owner approved). Not deployed.
- Related: [ADR-160](adr-160-threads-account-deletion-propagation.md) (the same event for threads), [ADR-053](adr-053-file-retention-and-zip-guardrails.md), [service guide](../04-backend/service-guide-file.md#deleting-an-account-adr-266)

## Context

`claw-auth-service` hard-deletes an account (`DELETE /users/me`): in one transaction it revokes the sessions, deletes the user
row and writes a `user.deleted` outbox event. There is no restore and no grace state. (An administrator's "delete" only suspends
and emits `user.deactivated`; it is not this event.) file-service did not consume `user.deleted`, so every upload, generated
file, extracted entry and published page of a deleted account stayed. On 2026-12-03 production held 1 such file (1.4 MB, one
former user) and no such published page.

## Decision

- file-service consumes `user.deleted` (`modules/account-deletion`). The handler only **records** the deletion in
  `deleted_accounts` (migration `20261203120000_add_deleted_accounts`) and starts a pass. Removal is retried from that record,
  not from the broker, which gives up after 3 retries and drops its dead letters after a day.
- **A record the database refuses is kept on the storage volume** (`FILE_STORAGE_PATH/.pending-deletions/<sha256>.json`, flushed
  then renamed) and the message is acknowledged; every pass offers it to the database again, for ever, across restarts. Only when
  the disk fails too is the message handed back to the broker.
- **The broker is not believed on its own.** Before each pass removes anything, file-service asks auth-service
  (`GET /api/v1/internal/users/:id/identity`, service token, an existing route). Only 404 `ENTITY_NOT_FOUND` allows a removal.
  An account auth still has: the record is discarded (so it can write again) and an error is logged. Any other answer, or none:
  nothing is removed and the account is retried with the same backoff.
- A purge pass removes, for that user id only: published pages, half-finished chunked uploads, and every file through
  `FileRemovalManager.removeTree` (bytes, chunks, row, one `file.deleted` each). It is bounded (5 accounts, 20 batches of 100
  files per account and pass, every 60 s), single-flight and idempotent. A file or upload folder that cannot be removed does not stop the others;
  the account is retried for ever with backoff up to 1 hour.
- **Nothing may appear afterwards.** Every write that makes a row for a user (file, archive entry, published page) runs in a
  transaction that takes the **shared** PostgreSQL advisory lock of that user id and checks `deleted_accounts`; recording a
  deletion takes the **exclusive** one. So the deletion waits for writes already running (the purge then sees them) and every
  later write is refused (410 `ACCOUNT_DELETED`; an archive entry stops the expansion) and its bytes are removed.
- The deletion stays open for at least 1 hour, because a request with a still-valid access token can stage upload chunks (disk
  only, no row). Then `user_id` is cleared; only its SHA-256 stays, as the permanent block.

## Consequences

- Public copies made for chat shares belong to the user and are removed with the account.
- `file.deleted` events still carry the file name, as for any deletion; audit retention applies to them.
- Deletions published before this release is running are not replayed (auth keeps no user id after publishing). Files that were
  already orphaned are **not** touched: the owner decides about them separately.
- The purge relies on one replica for single flight only; two replicas would repeat work, not remove anything wrong.
- Between the record and auth's answer, writes for that id are refused. If auth is unreachable, a forged event therefore blocks
  that account's new files until auth answers.
- Delivery depends on auth publishing the event: its publisher does not use a confirmed publish, so a message lost between auth
  and the broker is not detected there.

## Addendum 2026-12-12 (ADR-293)

The event is now delivered three times (`round` 0, +1 h, +24 h, same `eventId`). A repeat finds an open deletion unchanged and
reopens a completed one for one more pass (`user_id` returns until it completes). Stored names carry no owner, so there is no
per-user disk sweep; bytes with no row are left to the retention sweeper. Every other service now consumes the same event
([ADR-293](adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md)).
