# Runbook: nightly backups and the outside uptime check

Code: `scripts/backup/` (backup, check, restore, proof), `infra/backup/` (installer, systemd units),
`.github/workflows/uptime-check.yml`. Manual one-off dumps: [database recovery](runbook-database-recovery.md).

## What happens

Every night at about 02:30 UTC `claw-backup.timer` runs `claw-backup.sh`:

| Backed up                                              | How                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| every database in every Postgres container, plus roles | `pg_dump -Fc`, `pg_dumpall --globals-only`; containers are discovered     |
| every database in both MongoDBs (shared and watchdog)  | `mongodump --archive --gzip`                                              |
| volume `file-storage-data` (user files)                | tar + gzip                                                                |
| volume `watchdog-archive-data` (watchdog's 90-day log) | tar + gzip; with the watchdog Mongo this is now its real off-server copy  |
| `/srv/clawai/.env`                                     | as is (it holds `ENCRYPTION_KEY`: without it stored credentials are lost) |

**The watchdog's "offsite" archive is on the server's own disk.** The watchdog moves records older than 90 days into
`WATCHDOG_OFFSITE_ARCHIVE_PATH`, which is the volume `watchdog-archive-data`. Only this backup takes a copy off the
server, so **until the setup below is done there is no copy anywhere else**. Newer records are in the watchdog's own
MongoDB, backed up as `mongo__claw-mongo-security-watchdog__db__claw_security_watchdog`. The Drive copy is not
tamper-proof: the server can delete what it uploaded, so someone with root on the server can delete it too.

**Not backed up:** MongoDB `claw_server_logs` and `claw_client_logs` (operational logs, 30-day TTL, most of the 7 GB;
`claw_audit`, with the usage ledger, IS backed up), Redis, RabbitMQ, Highlight clips and uploads, local AI models,
Grafana, Prometheus, ClamAV signatures, TLS certificates (reissued).

Every file is encrypted with [age](https://age-encryption.org) **before it is written to disk**. The server holds only
the public key, so neither the server nor Google can read a backup. **If the private key is lost, every backup is
useless.** Copies go to `/var/backups/claw-backup/runs/<time>/` and to Google Drive, folder `ClawAI-Backups`.
`MANIFEST.sha256` is written and uploaded last, only for a complete run; an incomplete one has `PARTIAL.sha256`.

Retention, local and Drive: the newest run of each of the last 7 days and of the last 4 weeks. The newest good run is
never deleted. Nothing old is deleted unless tonight's run was good. Incomplete runs are removed after 3 days.

The run is niced, I/O idle, limited to 1 GB of memory, holds a lock, and refuses to start under 20 GB free.

## One-time setup

Steps 1 and 2 run on the **owner's Windows PC** (PowerShell). The private key never leaves it.

### 1. Make the encryption key (PC)

```powershell
winget install --id FiloSottile.age -e
winget install --id Rclone.Rclone -e
# open a new PowerShell window so both are on PATH
age-keygen -o "$env:USERPROFILE\claw-backup-key.txt"
age-keygen -y "$env:USERPROFILE\claw-backup-key.txt"     # prints age1... : the PUBLIC key, safe to share
```

Save a second copy of `claw-backup-key.txt` in a password manager. Never put it in the repository or on the server.

### 2. Google Drive access (PC, owner approves once)

rclone's built-in Google client is [being retired during 2026](https://rclone.org/drive/#making-your-own-client-id), so
use the project's own. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), in the project
that already serves ClawAI's Google sign-in:

1. APIs & Services, Library: "Google Drive API" is enabled.
2. Google Auth Platform, Audience: publishing status is **In production** (in "Testing" the access dies after 7 days).
3. Google Auth Platform, Clients, **Create client**, type **Desktop app**, Create. Copy the client ID and secret.

Then:

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" config create gdrive drive client_id=PASTE_ID client_secret=PASTE_SECRET scope=drive.file config_auth_no_browser=true
```

It prints a link `http://127.0.0.1:53682/auth?state=...`. Open it, choose the Google account, click **Allow**. The
command ends and `claw-drive.conf` now holds the access. `drive.file` means rclone can only see files it created, never
the rest of the Drive. Keep `claw-drive.conf` next to the key: a restore needs it.

### 3. Install on the server

The code must already be deployed (`ls /srv/clawai/infra/backup`).

```powershell
scp "$env:USERPROFILE\claw-drive.conf" <user>@<server>:/tmp/claw-drive.conf
```

```bash
cd /srv/clawai && sudo bash infra/backup/install-backup.sh \
  --age-recipient age1PASTE_PUBLIC_KEY \
  --rclone-config /tmp/claw-drive.conf
```

The installer installs `age` and a pinned, checksum-verified rclone (`/opt/claw-backup/bin/rclone`), moves the Drive
config to `/etc/claw-backup/rclone.conf` (0600, the `/tmp` copy is deleted), installs both timers, **runs the first
backup** and verifies. It is safe to run again; with no arguments it keeps the configuration.

### 4. Prove it once with the real key (PC)

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" lsf gdrive:ClawAI-Backups
rclone --config "$env:USERPROFILE\claw-drive.conf" copy gdrive:ClawAI-Backups/<run>/env.age "$env:TEMP\claw-check"
age -d -i "$env:USERPROFILE\claw-backup-key.txt" "$env:TEMP\claw-check\env.age" | Select-Object -First 1
Remove-Item -Recurse -Force "$env:TEMP\claw-check"
```

A first line of the server's `.env` means the whole chain works. Then check the security history left the server:

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" lsf gdrive:ClawAI-Backups/<run> --include "*watchdog*"
```

It must list `volume__watchdog-archive-data.tar.gz.age` and
`mongo__claw-mongo-security-watchdog__db__claw_security_watchdog.archive.gz.age`.

## Day to day

```bash
sudo bash /srv/clawai/infra/backup/install-backup.sh --check   # timers, last status, age
cat /var/lib/claw-backup/status.json
journalctl -u claw-backup -n 80 --no-pager
sudo systemctl start claw-backup.service                       # run now
systemctl list-timers 'claw-backup*'
```

Settings: `/etc/claw-backup/backup.env` (names and defaults in `scripts/backup/backup-lib.sh`).

## How the owner hears that backups stopped

A failed run leaves `claw-backup.service` failed. `claw-backup-check.service` runs hourly and fails when the last good
run is 26 hours old or older, which also covers a run that never started. The
[watchdog host collector](runbook-watchdog-host-collector.md) reports failed units, and the security watchdog raises
"Failed systemd units on the host: claw-backup..." and emails it **in its daily digest**.

| Message in the log                            | Do                                                                                            |
| --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `container X is 'exited' ... NOT backed up`   | start it, or add it to `CLAW_BACKUP_SKIP_CONTAINERS` and run once with `--accept-removed`     |
| `... was in the last good backup and is gone` | if removed on purpose: `sudo bash /srv/clawai/scripts/backup/claw-backup.sh --accept-removed` |
| `upload to gdrive:... failed`                 | Drive full, or access revoked: redo setup step 2, then step 3 with only `--rclone-config`     |
| `only N GB free`                              | free disk space                                                                               |

## Restore

The target containers must be running; stop the application services first.

### Rehearsal (changes nothing live)

Start empty database containers named `test-<original name>`, then:

```bash
sudo bash scripts/backup/claw-restore.sh fetch latest /root/restore
sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt --prefix test-
```

### The server is gone

1. New Linux server with Docker; clone the repository to `/srv/clawai`.
2. Copy `claw-backup-key.txt` and a **copy** of `claw-drive.conf` to `/root/`.
3. `sudo bash infra/backup/install-backup.sh --age-recipient age1... --rclone-config /root/claw-drive.conf --skip-first-run`
   then `sudo systemctl stop claw-backup.timer claw-backup-check.timer` (an empty server must not back itself up).
4. `sudo bash scripts/backup/claw-restore.sh fetch latest /root/restore`
5. Put the secrets back:
   `sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt --overwrite-live --only env.age --env-out /srv/clawai/.env`
6. Start only the databases:
   `docker network create claw-network; docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml up -d`
7. `sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt --overwrite-live`
   This **drops and replaces** each database. One item that fails does not stop the rest; the end lists what failed.
   `claw-firecrawl-postgres` (scraper queue, disposable) lives in the services compose file, so it is reported as not
   running here: ignore it, or start it with `--profile firecrawl` first.
8. Start the whole stack, check the site, then `shred -u /root/claw-backup-key.txt`, `rm -rf /root/restore`,
   and `sudo systemctl start claw-backup.timer claw-backup-check.timer`.

If rclone cannot be used, download one run folder from Drive in a browser and pass that folder to `claw-restore.sh`.

## The outside uptime check

`.github/workflows/uptime-check.yml` asks `https://claw-ai.co/api/v1/health`, five tries a minute apart, and fails
when there is no good answer or sign-in or chat is down. GitHub emails a failed scheduled run to the person who last
changed its schedule (check Settings, Notifications, Actions: email, failed workflows). It needs no secrets and still
works when the server and its mail are both dead. A second job in the same workflow asks the security watchdog if it is
ok ([watchdog runbook, section 5](runbook-security-watchdog-setup.md#5-the-outside-check-on-the-watchdog-itself)).

```bash
gh workflow run uptime-check.yml                      # run it now (read-only GETs)
gh run list --workflow=uptime-check.yml --limit 10    # event "schedule" shows when GitHub really ran it
```

**It is a backstop, not a fast alarm.** The schedule says every 10 minutes, but GitHub does not keep it: between
2026-12-04 and 2026-12-10 this repository's daily scheduled workflows started 1 to 15 hours late, and in its first
6 hours the uptime check was never started by its schedule. A server that dies can go unnoticed for hours.

**For an alarm within minutes (owner, once, free):** add a monitor at an outside service such as UptimeRobot or Better
Stack. Type: keyword, URL `https://claw-ai.co/api/v1/health`, alert when the text
`"name":"auth-service","status":"up"` is missing, every 5 minutes, alert to an e-mail address or phone that does not
depend on this server.

It does **not** see backup age (nothing about backups is published) and does not test the server's mail while the site
is up. GitHub also disables scheduled workflows after 60 days without repository activity.

## Proof

```bash
bash scripts/backup/restore-proof.sh                    # throwaway containers: backup, upload, restore, compare
node --test tools/__tests__/backup-scripts.test.mjs     # retention and guards
```

Upgrading rclone: change the version and both checksums at the top of `infra/backup/install-backup.sh`.
