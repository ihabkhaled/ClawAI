> **DRAFT.** See [`DRAFT-NOTICE.md`](DRAFT-NOTICE.md). These instructions describe the intended
> standalone install; the standalone repo does not exist yet, so none of this has been run outside
> the parent monorepo workspace it currently lives in.

# Installing Security Watchdog

## Requirements

- Node.js 26+
- A MongoDB instance dedicated to this service (never shared with another application's
  database — this service's own data, and nothing else, should ever live in it)
- Network access to whatever it is asked to watch (log files, the container runtime socket, the
  databases it monitors) — read access only unless an operator explicitly enables an action

## 1. Get the code

```bash
git clone <this repo's URL, once it exists>
cd security-watchdog
npm install
```

## 2. Configure

Copy the example environment file and fill it in:

```bash
cp .env.example .env
```

| Variable                        | Required           | Purpose                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WATCHDOG_MONGO_URI`            | Yes                | Connection string to this service's own MongoDB.                                                                                                                                                                                                                                                                                          |
| `WATCHDOG_MONGO_DB`             | No                 | Database name. Defaults to `claw_security_watchdog`.                                                                                                                                                                                                                                                                                      |
| `WATCHDOG_AUTO_ACTION_ENABLED`  | No                 | Must be the literal string `true` to allow any automatic remediation action. Defaults to `false` — leave it off until you have reviewed what actions are possible and decided you want them automated.                                                                                                                                    |
| `WATCHDOG_LOG_LEVEL`            | No                 | Log verbosity. Defaults to `info`.                                                                                                                                                                                                                                                                                                        |
| `WATCHDOG_LOGIN_PATHS`          | No                 | Paths a `POST` signs in on, comma separated. Defaults to `/api/v1/auth/login`; set it to your own sign-in path.                                                                                                                                                                                                                           |
| `WATCHDOG_RETENTION_DAYS`       | No                 | How long (days) findings and events are kept before being archived and deleted. Defaults to `90`.                                                                                                                                                                                                                                         |
| `WATCHDOG_OFFSITE_ARCHIVE_PATH` | Yes, in production | Where archived batches are written before deletion. **The built-in default writes to a local path, which is not itself an offsite copy** — point this at storage that is actually synced off the host (a mounted bucket, a backed-up directory, etc.), or provide your own archiver (see "Pointing retention at your own storage" below). |

## 3. Run

```bash
npm run build
npm start
```

Or for local development:

```bash
npm run dev
```

## 4. Wire up the external heartbeat check

This service protects itself against being silently disabled by exposing a heartbeat endpoint. To
get an alert if it ever goes dark:

1. Create a free account with an external uptime monitor (for example UptimeRobot or
   cron-job.org) — a service that is not hosted by you, so it can notice if your own
   infrastructure goes down.
2. Point a monitor at this service's heartbeat endpoint, on whatever interval your monitor's free
   tier allows.
3. Configure the monitor to alert you (email, and ideally a second channel) on anything other than
   a healthy response.

## Pointing retention at your own storage

The bundled archiver is a local-filesystem default — good for a first run, not a real offsite copy.
Either:

- point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a directory that is itself backed up or synced off this
  host, or
- implement the archiver interface against your own storage (S3, GCS, Backblaze B2, or anything
  else) and wire it in where the retention scheduler is started.

Either way: this service never deletes a record until the archive write for its batch is
confirmed. If you plug in your own archiver and it isn't confirming correctly, nothing will be
deleted — which is the safe failure mode, but worth noticing and fixing.
