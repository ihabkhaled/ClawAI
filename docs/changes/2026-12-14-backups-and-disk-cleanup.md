# Change - Production gets encrypted off-server backups, and each deployment cleans its own disk garbage

Decision: [ADR-304](../13-adr/adr-304-production-backups-and-disk-hygiene.md). Runbooks:
[runbook-backups](../11-runbooks/runbook-backups.md),
[runbook-production-disk-cleanup](../11-runbooks/runbook-production-disk-cleanup.md). QA record:
[2026-12-14](../qa-evidence/2026-12-14-backups-and-disk-cleanup.md).

**State: on main and installed on the server 2026-12-15.** Installed on the server 2026-12-15: the first real backup ran (64 files, 1.42 GiB, exit 0, about 10 minutes, 504 MB peak memory), reached Google Drive, and one file was decrypted with the owner's key. The daily timer (02:37 UTC) and the freshness check are enabled. **A full restore of a real backup is not proven; restores are only ever tested on made-up data in throwaway containers.**

## Files

- `scripts/backup/*` (backup, check, restore, restore proof, shared library)
- `infra/backup/*` (installer and systemd units)
- `scripts/deploy-prod.sh` (disk clean-up after each deployment)
- `tools/__tests__/deploy-prod*`, `tools/__tests__/backup-scripts.test.mjs`, `tools/__tests__/helpers/backup-fakes.mjs`

## Before

Production had no backups: the `claw-backup` timer had never been installed. The disk reached 87%: 157 GB of dangling
images were never removed and the build cache held 101 GB. The scripts in the repository kept a copy on the server and
left out the log databases, Redis and RabbitMQ.

## Change

- Backed up: every Postgres, MongoDB (logs included), Redis and RabbitMQ (definitions) container, the user-file and
  watchdog volumes and the server `.env`.
- Each item is streamed `dump | zstd | age | rclone` to the owner's Google Drive folder `ClawAI-Backups`
  (scope `drive.file`). No backup is kept on the server, which holds only the public key.
- Runs are named `<UTC date-time>_<release>_<daily|pre-release|post-release>` and verified against Drive's checksums.
- Old runs go to Drive's trash, and only the server that made a run may prune it.
- A restore writes nothing without `--confirm-overwrite <exact target>` and first proves every file decrypts. Restores
  are tested only on made-up data.
- After a deployment that built something, dangling images are removed and the build cache is bounded to 10 GB; disk use
  above 20% prints a warning. Volumes and tagged images are not touched.

## What the owner does

1. Make the age key on your own PC and keep a second copy in a password manager.
2. Make the Drive access (your own OAuth client, scope `drive.file`).
3. After the code is deployed, run `infra/backup/install-backup.sh` on the server.
4. Prove once, with the real key, that a file from Drive decrypts.

Exact commands: [runbook-backups](../11-runbooks/runbook-backups.md).
