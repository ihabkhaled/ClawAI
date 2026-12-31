# Runbook: encrypted backups to Google Drive and the outside uptime check

Code: `scripts/backup/` (backup, check, restore, proof), `infra/backup/` (installer, systemd units),
`.github/workflows/uptime-check.yml`. Manual one-off dumps: [database recovery](runbook-database-recovery.md).

## What happens

Every night at about 02:30 UTC `claw-backup.timer` runs `claw-backup.sh` (kind `daily`). The deployer can also run it
around a release ([below](#release-backups-and-the-command-line)).

**Nothing is kept on the server.** Each dump is a pipe, `dump | zstd | age | rclone rcat`, straight to Google Drive:
no dump file is ever written to the server disk. Only a lock, `status.json`, the inventory and the last-success time
live in `/var/lib/claw-backup`.

| Backed up                                                      | How                                                                       | File on Drive                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------- |
| every database in **every** Postgres container, plus roles     | `pg_dump -Fc -Z0`, `pg_dumpall --globals-only`                            | `pg__<container>__db__<db>.dump.zst.age`          |
| every database in **every** MongoDB, operational logs included | `mongodump --archive` (`claw_server_logs`, `claw_client_logs` too)        | `mongo__<container>__db__<db>.archive.zst.age`    |
| **every** Redis                                                | `BGSAVE`, wait for it to finish, then the RDB file                        | `redis__<container>.rdb.zst.age`                  |
| **every** RabbitMQ: users, vhosts, queues, exchanges, policies | `rabbitmqctl export_definitions -`                                        | `rabbitmq__<container>__definitions.json.zst.age` |
| volume `file-storage-data` (user files)                        | tar                                                                       | `volume__file-storage-data.tar.zst.age`           |
| volume `watchdog-archive-data` (watchdog's 90-day log)         | tar; with the watchdog MongoDB this is its real off-server copy           | `volume__watchdog-archive-data.tar.zst.age`       |
| `/srv/clawai/.env`                                             | as is (it holds `ENCRYPTION_KEY`: without it stored credentials are lost) | `env.zst.age`                                     |

Volumes are read from their folder on the server, by root. Where that folder is out of reach (Docker Desktop), the bytes
come from a container that has the volume; if there is none, that volume fails loudly. No helper container is started,
because the security watchdog would report it as a high alert.

| Not backed up                                | Why                                          |
| -------------------------------------------- | -------------------------------------------- |
| **messages waiting in RabbitMQ queues**      | transient; only the definitions are exported |
| MongoDB `local` and `config`                 | MongoDB's own internals                      |
| Highlight clips and uploads, local AI models | large, reproducible                          |
| Grafana, Prometheus, ClamAV signatures       | rebuilt                                      |
| TLS certificates                             | reissued                                     |

**Databases are discovered, never listed.** A container is Postgres, MongoDB, Redis or RabbitMQ by its image variables
(`PG_MAJOR`, `MONGO_VERSION`, `REDIS_VERSION`, `RABBITMQ_VERSION`) or its image name (`postgres`, `pgvector`,
`*-postgres`, `mongo`, `redis`, `rabbitmq`), never by container name, so a new database is backed up the first night.

**A run fails (non-zero, and the check alerts) when**

- a running database container produced no backup file (the coverage guard),
- a database container is stopped, or one of the four kinds has no running container,
- a database or volume that the last good run had is gone,
- a dump, the compression, the encryption or the upload fails (the dump is retried once),
- Drive's checksum or size of an uploaded file differs from what was sent.

**The watchdog's "offsite" archive is on the server's own disk.** The watchdog moves records older than 90 days into
`WATCHDOG_OFFSITE_ARCHIVE_PATH`, which is the volume `watchdog-archive-data`. Only this backup takes a copy off the
server, so **until the setup below is done there is no copy anywhere else**. The Drive copy is not tamper-proof: the
server can delete what it uploaded, so someone with root on the server can delete it too.

### Compression and encryption

Every stream is compressed with `zstd -T2 -12` **before** encryption (encrypted bytes do not compress). Level 12 with
two threads needs about 150 MB, which fits the unit's 1 GB limit beside age, rclone and docker; `-19 --long=27` with
`-T0` needs several hundred MB per thread and could be killed. Change it with `CLAW_BACKUP_ZSTD_ARGS`; restoring
needs no flag.

Then every file is encrypted with [age](https://age-encryption.org). The server holds only the public key, so neither
the server nor Google can read a backup. **If the private key is lost, every backup is useless.**

### Names, manifest, retention

A run is one folder in `gdrive:ClawAI-Backups` named `<UTC date-time>_<release>_<kind>`:

```
2026-12-14T0230Z_v1.298.0_daily
```

- `release` is the `version` in the root `package.json` of the deployed checkout `/srv/clawai`, the same field
  `scripts/deploy-prod.sh` calls `DEPLOYMENT_VERSION`. A daily run that cannot read it is named `unknown`; a release
  run refuses.
- `kind` is `daily`, `pre-release` or `post-release`.

`MANIFEST.sha256` (the sha256 of every encrypted file) is uploaded **last**, only for a complete run. An incomplete run
has `PARTIAL.sha256` or nothing.

Retention, on Drive only:

| Kind                                             | Kept                                             |
| ------------------------------------------------ | ------------------------------------------------ |
| every complete run younger than 7 days, any kind | all of them, however many there are in a day     |
| `daily`, older                                   | the newest run of each of 4 weeks                |
| `pre-release`, `post-release`, older             | every run of the last 10 releases, for each kind |
| incomplete, any kind                             | 3 days                                           |

The newest good run of each kind is never deleted. Nothing is deleted unless the current run is complete, and
`--no-prune` deletes nothing at all. What is deleted goes to **Drive's trash**, where it can be taken back for 30 days
(it counts against the Drive quota until then).

**Only this server's runs are pruned.** The installer writes an id to `/etc/claw-backup/host-id`; every run carries it
(a `HOST-<id>` file and the first line of its manifest). A second or rebuilt server has another id, so it cannot remove
these runs, and its own are not removed by this one. Delete runs of a retired server by hand in Drive.

The run is niced, I/O idle, limited to 1 GB of memory, holds a lock, and refuses to start under 200 MB free in
`/var/lib/claw-backup` (a sanity floor: nothing large is written).

### Space on Drive

No sizes are written here: this repository is public, and they change as the data grows. Work them out when needed:

1. **One run:** the last line of a backup's log gives its size (`backup <run> GOOD: ...`), also `lastRunBytes` in
   `/var/lib/claw-backup/status.json`.
2. **Kept:** that size times the runs the retention above keeps (every run younger than 7 days, the weekly runs and the
   release runs; two runs per release plus the nightly one).
3. **Trash:** add the runs pruned in the last 30 days. They still count against the quota.
4. **Days left:** the free space divided by what one day adds (size of one run times the runs of a day).

**Watch the quota:** `rclone about` on the server's remote (see the table below for the config path), or the storage
page of the Google account.

**When Drive is full** every upload fails. Releases then abort at the `pre-release` run, nightly runs fail, and pruning
does not run (it only runs after a good backup), so it does not heal by itself. Empty the Drive trash, or buy more
storage. Emptying the trash removes the pruned runs for good and keeps the runs in `ClawAI-Backups`; it empties the
whole account's trash. Do not delete run folders to make room without checking that a newer complete run
(`MANIFEST.sha256`) exists.

`CLAW_BACKUP_KEEP_DAILY`, `CLAW_BACKUP_KEEP_WEEKLY` and `CLAW_BACKUP_KEEP_RELEASES` in `/etc/claw-backup/backup.env`
set what is kept. Lowering them shortens how far back you can restore.

## Release backups and the command line

```bash
sudo bash /srv/clawai/scripts/backup/claw-backup.sh [--kind daily|pre-release|post-release] \
  [--release vX.Y.Z] [--timeout SECONDS] [--lock-wait MINUTES] [--accept-removed] [--no-prune]
```

| Option        | Meaning                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------- |
| `--kind`      | default `daily`                                                                              |
| `--release`   | default: read from `/srv/clawai/package.json`                                                |
| `--timeout`   | total seconds, lock wait included; default none                                              |
| `--lock-wait` | minutes to wait when another run holds the lock; default 0 for `daily`, 30 for release kinds |
| `--no-prune`  | delete no old run afterwards                                                                 |

| Exit  | Meaning                                                      |
| ----- | ------------------------------------------------------------ |
| `0`   | a good backup (the only result to rely on)                   |
| `1`   | failed or incomplete                                         |
| `2`   | wrong arguments, or a release run that cannot read a release |
| `75`  | the lock was not obtained in time                            |
| `124` | `--timeout` reached                                          |
| `143` | stopped by a signal                                          |

Run by hand as root outside systemd, the script puts itself in a scope with the unit's limits (1 GB, lowest CPU and
I/O priority).

### What the deployer runs

`scripts/deploy-prod.sh` runs the backup itself, before and after every release (owner order 2026-12-15). A release
is any deployment that moves the deployed commit or recreates a container, whether or not it rebuilds a service.
Deploying the commit that is already live takes none.

| Kind           | When                                                                                                                                        | If it fails                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pre-release`  | every release, with or without a migration; after the build, before any container is recreated or reloaded; named after the **old** release | the deployment is **aborted**, nothing recreated, image tags put back                      |
| `post-release` | every release, after the healthy rollout is recorded, before the disk clean-up; named after the **new** release                             | the release stays live and green; the log and a warning on the GitHub run name the failure |

**Why.** Before: the way back if the release damages data (a migration is never reversed, and new code writes data
from its first second). After: a restore point that matches the new schema.

**Before and now.** Until 2026-12-15 the `pre-release` run was taken only for a release that changed a Prisma
`migration.sql`. Until 2026-12-24 a release that rebuilt no service took neither. A first deployment names its first
run `v0.0.0`.

**After a failed `post-release` run** (the GitHub run is green with a warning "Post-release backup failed"), run it by
hand: `sudo bash /srv/clawai/scripts/backup/claw-backup.sh --kind post-release --release vX.Y.Z`. The 26-hour check
does not catch it, because the `pre-release` run of the same release already counts as a recent good backup.

**Time.** One run takes about 10 minutes (measured 2026-12-24), so a release spends about 20 minutes in backups. Every
release made by the pipeline rebuilds the frontend and was already backed up afterwards, so it takes about 10 minutes
longer than before; a hand deployment that rebuilds nothing takes about 20 minutes longer. The deploy job has GitHub's
default limit of 360 minutes and the build is capped at 180.

**Low disk on the server** (under 200 MB free in `/var/lib/claw-backup`) makes the tool exit 1 like any other failure:
the release is aborted before any container moves. No dump is written to the server disk, but `BGSAVE` rewrites each
Redis's own RDB file, which needs room for one copy of it.

It passes `--timeout 7200 --lock-wait 60` (`CLAW_DEPLOY_BACKUP_TIMEOUT` changes the first), prints a
"still running" line every 30 s, uses `sudo -n` when the deploy user cannot read `/etc/claw-backup`, and on a host
without that directory warns and deploys.

### A release that cannot wait (override)

A broken tool, a full Drive or **one stopped database container** aborts every release, urgent fixes too. First try to
fix the cause (see the message table below). If the release cannot wait, deploy by hand on the server, logged in as
`deploy`. The GitHub workflow cannot pass the override.

```bash
cd /srv/clawai
CLAW_DEPLOY_SKIP_BACKUP=1 CLAW_DEPLOY_TRIGGER=manual bash ./scripts/deploy-prod.sh <release commit SHA>
```

No backup at all is taken, before or after. Do not put the variable in front of `sudo` (it is dropped there) and do not
save it in `.env` or a shell profile.

**The deploy robot logs in as `deploy`, not your user.** It needs `/etc/sudoers.d/claw-backup-deploy` (one line: `deploy` may run `bash <repo>/scripts/backup/claw-backup.sh *` as root; the installer writes it). Without it the pre-release backup fails with `sudo: I'm sorry ... I can't do that` and the deployment aborts before any container is touched (happened 2026-12-15, v1.300.1; fixed by adding the rule and re-running the deploy).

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
use our own. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), in the **platform-connections
project** (the one that holds the OAuth app of [platform connections](runbook-platform-connections-go-live.md); read
[which project the client may live in](#which-google-cloud-project-the-backup-client-may-live-in) first):

1. APIs & Services, Library: "Google Drive API" is enabled.
2. Google Auth Platform, Audience: publishing status is **In production** (in "Testing" the access dies after 7 days).
3. Google Auth Platform, Clients, **Create client**, type **Desktop app**, Create. Copy the client ID and secret.
   If you use a **Web application** client instead, add `http://127.0.0.1:53682/` (with the trailing slash) to its
   **Authorised redirect URIs**, or Google refuses the sign-in in the step below.

Then:

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" config create gdrive drive client_id=PASTE_ID client_secret=PASTE_SECRET scope=drive.file config_auth_no_browser=true
```

It prints a link `http://127.0.0.1:53682/auth?state=...`. Open it, choose the Google account, click **Allow**. The
command ends and `claw-drive.conf` now holds the access. `drive.file` means rclone can only see files it created, never
the rest of the Drive. Keep `claw-drive.conf` next to the key: a restore needs it.

### Which Google Cloud project the backup client may live in

**Rule: the backup's OAuth client lives in a project where no user-facing feature revokes tokens for the Google account
that holds the backups.** Revoking one Google token removes that user's **whole grant** to the Cloud project, every
client of that project included, not only the token or the client that asked.

**What happened (2026-12-25).** The backup client shared a project with Highlight Studio's YouTube client. Disconnecting
YouTube revokes its token, so doing that with the backup account also killed the Drive sign-in. Two releases then failed
at the pre-release backup (`401` / `invalid_grant`). The backup client now lives in the platform-connections project.

Where the code revokes a Google token (check again before you move the client):

| Feature                                                 | Revokes at Google                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Highlight Studio YouTube (`claw-live-service`)          | on disconnect and on account deletion                                                            |
| Gmail, Drive, Calendar connectors (`workspace-service`) | on account deletion (`GOOGLE_REVOKE_URL`); an ordinary disconnect does not call it               |
| Platform connections (`claw-plugin-service`)            | on disconnect, **only if** the Google OAuth app has a `revocationUrl`; the Google seeds set none |

**Caveat.** The platform-connections project is safe only while its Google OAuth app has **no** `revocationUrl`. An
admin can add one (the OAuth app screen, or the file read by `scripts/ops/enter-platform-oauth-apps.mjs`); from then on a
user disconnecting a Google platform with the backup account removes the backup's grant too. Before adding one, move the
backup client to a project of its own. Removing the app's access from the Google account's own settings, or deleting the
ClawAI account whose connector uses that project and that Google account, has the same effect.

**After changing the client or the project**, redo this step, then step 3 with only `--rclone-config`. Under
`drive.file` the new app **cannot see the old app's `ClawAI-Backups` folder**: it starts a new one with the same name and
never prunes the old runs. Delete the old folder by hand in Drive once the new runs are proven and you no longer need it
(to restore from it, download the files in the Drive web page; the same age key decrypts them).

### 3. Install on the server

The code must already be deployed (`ls /srv/clawai/infra/backup`).

The Drive config is a secret: it goes into your own home folder on the server, readable by you only, never `/tmp`.
The first line makes an empty private file, and `scp` keeps its mode when it writes into it.

```powershell
ssh <user>@<server> "install -m 600 /dev/null claw-drive.conf"
scp "$env:USERPROFILE\claw-drive.conf" <user>@<server>:claw-drive.conf
```

```bash
cd /srv/clawai && sudo bash infra/backup/install-backup.sh \
  --age-recipient age1PASTE_PUBLIC_KEY \
  --rclone-config ~/claw-drive.conf
```

The installer installs `age`, `zstd` and a pinned, checksum-verified rclone (`/opt/claw-backup/bin/rclone`), moves the
Drive config to `/etc/claw-backup/rclone.conf` (0600, your copy is deleted), writes the host id, installs both timers,
**runs the first backup** and verifies. It is safe to run again; with no arguments it keeps the configuration.

**Who can run code as root here.** The units run the scripts straight from `/srv/clawai`, which every deploy updates, so
whoever can push to `main` can run code as root on the server. This is accepted by design.

### 4. Prove it once with the real key (PC)

Install zstd too (`winget search zstandard`, or a release from `github.com/facebook/zstd`). Decrypt to a file, never
through a PowerShell pipe (it changes binary bytes).

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" lsf gdrive:ClawAI-Backups
rclone --config "$env:USERPROFILE\claw-drive.conf" copy gdrive:ClawAI-Backups/<run>/env.zst.age "$env:TEMP\claw-check"
age -d -i "$env:USERPROFILE\claw-backup-key.txt" -o "$env:TEMP\claw-check\env.zst" "$env:TEMP\claw-check\env.zst.age"
zstd -d "$env:TEMP\claw-check\env.zst" -o "$env:TEMP\claw-check\env.txt"
Get-Content "$env:TEMP\claw-check\env.txt" -TotalCount 1
Remove-Item -Recurse -Force "$env:TEMP\claw-check"
```

A first line of the server's `.env` means the whole chain works. Then check the security history left the server:

```powershell
rclone --config "$env:USERPROFILE\claw-drive.conf" lsf gdrive:ClawAI-Backups/<run> --include "*watchdog*"
```

It must list `volume__watchdog-archive-data.tar.zst.age` and
`mongo__claw-mongo-security-watchdog__db__claw_security_watchdog.archive.zst.age`.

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
| `no running <kind> container was found`       | start it (all four kinds are required: `CLAW_BACKUP_REQUIRE_KINDS`)                           |
| `coverage: ... produced no backup file`       | read the error above it for that container and fix the cause                                  |
| `... was in the last good backup and is gone` | if removed on purpose: `sudo bash /srv/clawai/scripts/backup/claw-backup.sh --accept-removed` |
| `... does not hold the bytes that were sent`  | run again; if it repeats, check Drive and the network                                         |
| `cannot reach gdrive:...`                     | Drive full, or access revoked: redo setup step 2, then step 3 with only `--rclone-config`     |
| `401` or `invalid_grant` from Drive           | the grant was removed: see which project the client may live in (step 2), then redo it        |
| `only N MB free`                              | free disk space                                                                               |

## Restore

**Restore into a throwaway container first.** Look at the data there, and only then decide about a live one.

`claw-restore.sh` writes into nothing until you name the target. Without `--confirm-overwrite <name>` it only prints
what each file would overwrite and exits 3. Give the flag once per container or volume, with its exact name (with the
`--prefix` if you use one). A name that matches nothing stops the run before anything is written. The end of the output
lists the flags for what was left out; copy only the ones you mean.

The target containers must be running; stop the application services first. Every file is `age(zstd(dump))`;
`claw-restore.sh` decrypts, decompresses and loads it (needs `age` and `zstd`).

| Exit | Meaning                                   |
| ---- | ----------------------------------------- |
| `0`  | everything selected was restored          |
| `1`  | something failed                          |
| `2`  | wrong usage                               |
| `3`  | a target was not confirmed, so left alone |

### Pick a run

```bash
sudo bash scripts/backup/claw-restore.sh list                                       # every run, by name
sudo bash scripts/backup/claw-restore.sh fetch 2026-12-14T0230Z_v1.298.0_daily /root/restore   # a named run
sudo bash scripts/backup/claw-restore.sh fetch latest /root/restore                 # newest complete run, any kind
sudo bash scripts/backup/claw-restore.sh fetch latest:pre-release /root/restore     # newest of one kind
```

`fetch` writes the encrypted files into the folder you name, which must be empty or new, and checks their sha256. That
folder is temporary: delete it after the restore. Restore uses only the files the run's manifest lists, and before it
writes anything it decrypts and decompresses every file it is about to use from end to end: one unreadable file stops
the whole restore with nothing changed. `latest` means the newest complete run in the Drive folder, whichever server
made it: if more than one server writes there, name the run.

### Into a throwaway container (changes nothing live)

Start an empty container named `test-<original name>`, from the same image, with a throwaway password. For the chat
database (the superuser name must be the same as the original's):

```bash
docker run -d --name test-claw-pg-chat -e POSTGRES_USER=<same user> -e POSTGRES_PASSWORD=throwaway pgvector/pgvector:pg16-bookworm

sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt \
  --prefix test- --only 'pg__claw-pg-chat__*'                                       # prints the plan, writes nothing
sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt \
  --prefix test- --only 'pg__claw-pg-chat__*' --confirm-overwrite test-claw-pg-chat

docker rm -f -v test-claw-pg-chat                                                   # when you are done
```

The same works for MongoDB (`test-claw-mongodb`), Redis, RabbitMQ and the volumes (`test-file-storage-data`).

### Into a live container (destroys what is there)

Only after the throwaway restore looked right. Take a fresh backup first, **with `--no-prune`** so that taking it
removes nothing (`sudo bash /srv/clawai/scripts/backup/claw-backup.sh --no-prune`), stop the application services, then
name exactly the one target:

```bash
sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt \
  --overwrite-live --only 'pg__claw-pg-chat__*' --confirm-overwrite claw-pg-chat
```

What each kind does to its target: Postgres drops and recreates each database and alters the roles (their passwords
too); MongoDB drops and replaces the collections of each database; Redis is stopped, gets the saved RDB file and is
started again; RabbitMQ imports the definitions over its own; a volume has the files unpacked over its content. A Redis
with append-only persistence turned on reads its append-only file instead of the RDB file; production Redis does not.

### The server is gone

This is the one case where every target is new and empty. Still read the printed plan before confirming.

1. New Linux server with Docker; clone the repository to `/srv/clawai`.
2. Copy `claw-backup-key.txt` and a **copy** of `claw-drive.conf` to `/root/`.
3. `sudo bash infra/backup/install-backup.sh --age-recipient age1... --rclone-config /root/claw-drive.conf --skip-first-run`
   then `sudo systemctl disable --now claw-backup.timer claw-backup-check.timer` (an empty server must not back itself
   up, not even after a reboot). The new server has its own host id, so it cannot prune the old server's runs.
4. `sudo bash scripts/backup/claw-restore.sh fetch latest /root/restore`
5. Put the secrets back:
   `sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt --overwrite-live --only env.zst.age --env-out /srv/clawai/.env`
6. Start only the databases:
   `docker network create claw-network; docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml up -d`
7. `sudo bash scripts/backup/claw-restore.sh restore /root/restore --identity /root/claw-backup-key.txt --overwrite-live`
   prints the plan (exit 3). Check every line is a new, empty container, then run it again with the printed
   `--confirm-overwrite` flags. One item that fails does not stop the rest; the end lists what failed.
   `claw-firecrawl-postgres`, `claw-firecrawl-redis` and `claw-firecrawl-rabbitmq` (scraper queue, disposable) live in
   the services compose file, so they are not running here: leave their flags out, or start them with
   `--profile firecrawl` first.
8. Start the whole stack, check the site, then `shred -u /root/claw-backup-key.txt`, `rm -rf /root/restore`,
   and `sudo systemctl enable --now claw-backup.timer claw-backup-check.timer`.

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
bash scripts/backup/restore-proof.sh                    # made-up data, all four kinds: backup, restore, compare
node --test tools/__tests__/backup-scripts.test.mjs     # fakes only: names, CLI, discovery, coverage, retention, restore
```

The proof also builds the research and auth schemas from their real migrations with made-up jobs and money, compares
them row by row after the restore and prints the recovery time ([Deep research restore](runbook-deep-research-alerts.md#restore)).

**Restore is never tested against a real database.** The proof runs inside its own nested Docker daemon
(`cbproof-dind-<pid>`, privileged): the host daemon only gets that one container, so the backup and the restore inside it
cannot see or touch any other container or volume. It checks that the nested daemon is another, empty one, and refuses
on a host that has `/etc/claw-backup`. Do not run it on the production server.

Upgrading rclone: change the version and both checksums at the top of `infra/backup/install-backup.sh`.

## Sizes stay out of the public log

The deploy log is public on GitHub and shows what the backup prints. The backup therefore logs how many files it sent, never how large
they are. The size of the last run is on the server only, in `/var/lib/claw-backup/status.json` (`lastRunBytes`).
