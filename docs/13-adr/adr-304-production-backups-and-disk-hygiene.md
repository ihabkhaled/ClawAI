# ADR-304: Production backups are streamed encrypted to the owner's Google Drive, and the deployer keeps the disk clean

- Status: Accepted (2026-12-14, the owner's decisions of that day). The code is on main.
  Installed on the server 2026-12-15: the first real backup ran (64 files, exit 0, about 10 minutes), reached Google Drive, and one file was decrypted with the owner's key. The daily timer (02:37 UTC) and the freshness check are enabled. **A full restore of a real backup is not proven; restores are only ever tested on made-up data in throwaway containers.**
- Amends: nothing. It is the first ADR for backups. The disk part extends the build-cache bound the deployer has had since
  2026-09-25 (header of `scripts/deploy-prod.sh`).
- Rules: [rule 63](../../rules/63-docs-move-with-code.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md) (the host-level numbers below are
  invariants of host scripts, not registry settings).
- Runbooks: [runbook-backups](../11-runbooks/runbook-backups.md),
  [runbook-production-disk-cleanup](../11-runbooks/runbook-production-disk-cleanup.md).

## Context

Two facts found on 2026-12-14:

- **Production had no backups.** Backup scripts and systemd units existed in the repository, but the `claw-backup` timer
  was never installed on the server. A lost disk or a bad migration would have lost every database and user file.
- **The disk reached 87%.** 157 GB of dangling images were never removed, and the build cache held 101 GB although the
  deployer asked for 20 GB (the dangling images pinned cache records, and the old `--keep-storage` flag most likely no
  longer acts as a ceiling).

The same disk could not hold local backup copies without making the second problem worse, and a copy on the same disk
does not survive losing the server.

## Decision

### What is backed up

1. **Every database container**: the 18 application Postgres (every database, plus roles), both MongoDB (every database,
   **the log databases included**), both Redis (the RDB file) and both RabbitMQ (definitions only; queued messages are
   transient and not part of a backup). The second Redis and RabbitMQ are the scraper's (Firecrawl), whose own Postgres
   is discovered and backed up too.
2. **The volumes** `file-storage-data` (user files) and `watchdog-archive-data` (the watchdog's archive).
3. **The server `.env`**: without `ENCRYPTION_KEY` the stored credentials in a restored database are unreadable.

Containers are discovered by what they are, never taken from a fixed list. A database that is stopped, produced no file or
was in the last good backup and is now gone fails the run.

### How it travels

4. Each item is one stream: dump, then **zstd**, then **age**, then `rclone rcat`. **Nothing is written to the server's
   disk** except the lock, the status file, the inventory and two hash lines.
5. **age with a classic X25519 key.** The server holds only the public key; **only the owner holds the private key**.
6. **Google Drive, folder `ClawAI-Backups`, OAuth scope `drive.file`**, so the server can see only the files it created,
   with the project's own OAuth client.
7. A run is checked against Drive's checksum and size of every file. `MANIFEST.sha256` is uploaded last and only for a
   complete run.

### When, names and retention

8. **Daily**, plus **pre-release** and **post-release** runs. A run is named
   `<UTC date-time>_<release>_<daily|pre-release|post-release>`. The daily timer starts the first; `scripts/deploy-prod.sh`
   starts the other two for every release: pre-release before any container is recreated (a failure aborts the
   deployment) and post-release after the healthy rollout (a failure warns, also on the GitHub run). A host without the
   tool warns and deploys.
   Amended 2026-12-15 (owner order: a backup before and after every release). Before, the pre-release run was taken
   only when the release carried a database migration. Now it is taken with or without one, once, because new code
   writes data from its first second. Amended 2026-12-24: a release that rebuilds no service (documents, nginx, the
   scanner, image-only containers) is backed up too; deploying the live commit again is not. The price is about 20
   minutes a release in backups (one run takes about 10 minutes, measured 2026-12-24) and more space on Drive under
   the unchanged retention of item 9 ([runbook](../11-runbooks/runbook-backups.md#space-on-drive)).
9. Retention, on Drive: **every complete run younger than 7 days**, then the newest daily run of each of 4 weeks and every
   release run of the last 10 releases; the newest good run of each kind is always kept; a partial run lives 3 days;
   nothing is pruned after a run that was not good. Pruned runs go to Drive's trash (30 days), and a server prunes only
   the runs that carry its own host id.
10. No good backup for 26 hours fails `claw-backup-check.service`, which the watchdog reports.
11. **Restore is safe by default** (the owner's order, 2026-12-14): nothing is written without
    `--confirm-overwrite <exact target>`, every needed file is decrypted and decompress-tested before anything is written,
    and only files listed in the manifest are restored. **Restores are tested only on made-up data** in throwaway
    containers, never on a production or development database.

### Disk

12. After every deployment that started a build (healthy, rolled back or failed), once the result is known:
    `docker image prune -f` (**dangling images only**), then the build cache bounded to **10 GB**, then one line with the
    disk use. The target is **10-20% used**; above 20% is a warning. A clean-up failure never changes the deployment's
    outcome. Images, containers, networks and volumes that are tagged or in use are never removed.

## Alternatives rejected

| Alternative                                | Why not                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| Keep a copy on the server as well          | Uses the disk that was already full, and dies with the server.         |
| The server holds the private key           | Whoever takes the server could then read every backup.                 |
| Full `drive` scope                         | A compromised server could read and delete the owner's whole Drive.    |
| Leave out logs, Redis and RabbitMQ         | The owner's order is every database; the earlier script left them out. |
| `docker system prune`, or `image prune -a` | Removes rollback images and images that scripts run on demand.         |
| `docker volume prune`                      | Can delete database volumes.                                           |

## Consequences

- **If the owner loses the private key, every backup is useless.** A second copy belongs in a password manager.
- The server can delete what it uploaded, so **the Drive copy is not tamper-proof** against someone with root on the
  server.
- A restore needs the private key and the Drive access, both on the owner's side.
- Backup size now counts against the owner's Drive quota, including the log databases.
- Unused **tagged** images are left alone and can still accumulate; the warning above 20% is the signal to look.
- Not backed up: Highlight clips and uploads, local AI models, Grafana, Prometheus, ClamAV signatures, TLS certificates.
- The owner must still make the key and the Drive access once, and `infra/backup/install-backup.sh` must be run on the
  server. Until then production still has **no** backup.
