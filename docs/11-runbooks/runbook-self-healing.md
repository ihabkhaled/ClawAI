# Runbook: self-healing fix requests (test accounts only)

An error of the coding agent that keeps coming back becomes a **fix request**. A person starts a runner on their own
computer; the ClawAI headless agent writes a test and a fix **inside a throwaway container**, and the runner saves a
**patch file and the test output** for a person to review. Nothing is applied, committed or pushed. Everything is **off**
until the steps below are done. Decision: [ADR-229](../13-adr/adr-229-wolverine-planes-and-incident-intake.md). Intake
itself: [runbook-incident-service](runbook-incident-service.md).

## States

`PROPOSED` (waiting) to `CLAIMED` (a runner has it) to `PREPARED` (waiting for a reviewer) to `REVIEWED` or
`REJECTED`. `FAILED`: the last attempt was used. One request per incident group, ever. One `CLAIMED` at a time (a
database index). A claim expires after `incident.fixLeaseSeconds`.

## When a group becomes a request

It is decided when a runner asks, never by a report arriving. All of: counted at least `incident.fixMinOccurrences`
(5), from at least `incident.fixMinAccounts` (2) **enrolled** accounts, severity at least `incident.fixMinSeverity`
(`MEDIUM`), fewer than `incident.fixMaxOpen` (5) requests open. Attempts: `incident.fixMaxAttempts` (2).

## Limits (all in the settings page)

| Setting                        | Default | What it stops                                                     |
| ------------------------------ | ------- | ----------------------------------------------------------------- |
| `incident.fixRunCapCents`      | 100     | Money of one attempt (the runner's `--max-usd` can only lower it) |
| `incident.fixDailyCapCents`    | 200     | Money reserved by all attempts of one UTC day; 0 stops all        |
| `incident.fixMaxModelRequests` | 60      | Model calls of one attempt                                        |
| `incident.fixRunMemoryMb`      | 4096    | Container memory                                                  |
| `incident.fixRunCpus`          | 2       | Container processors                                              |

The daily cap is enforced by the server: a claim reserves the full per-run cap before anything runs, and nothing gives it
back. **What actually spends is the ClawAI account.** The per-run cap is checked by the agent inside the container and
the runner limits the number of calls and fixes the model, but the hard stop is the account: use a **dedicated test
account with a small balance**, never an admin.

## What switching on changes on production

Checked 2026-12-25 from outside: `GET https://claw-ai.co/api/v1/incidents/mine` answers 502, so the service is **off**.
Going live changes these things and nothing else. Steps 0 to 2 are reversible; a sent report is kept up to
`incident.eventRetentionDays`.

| Step                                                                          | What changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Money                                         |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Turn the service on ([runbook-incident-service](runbook-incident-service.md)) | `.env` gains `PG_INCIDENT_PASSWORD`, `INCIDENT_DATABASE_URL`, `INCIDENT_SERVICE_URL`, `CLAW_INCIDENT_SERVICE=true`. New containers `claw-pg-incident` and `claw-incident-service` (768 MB limit) and the volume `pg-incident-data`. The certificate may need re-issuing. The deploy builds the service, runs its migrations and recreates health-service. `/api/v1/incidents` answers 401 instead of 502, the status page and Prometheus (`claw-incident`) watch it, and the backup job includes its database from then on. Every switch is still OFF | none                                          |
| Enrol and set limits (steps 2 and 3)                                          | One row per setting in the service's database, each in its audit log. No user-visible change                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none                                          |
| Open intake (step 4)                                                          | Only the enrolled accounts can register a key and send reports; only they are stored                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none                                          |
| Runner secret (step 5)                                                        | `.env` gains `INCIDENT_HEAL_TOKEN`; the container is recreated; the runner routes answer it (still 404 at the edge)                                                                                                                                                                                                                                                                                                                                                                                                                                   | none                                          |
| `repair_jobs` ON (step 6)                                                     | Fix requests are proposed when a runner asks. Nothing runs on the server: a person starts the runner on their own computer                                                                                                                                                                                                                                                                                                                                                                                                                            | reserved per claim; spent by the test account |

Not changed: no other service's behaviour, no other user, no code, no git repository. No report starts anything.

## Go live, for our own test accounts only

Do the steps in this order; each one has a check. Nothing before step 6 can spend money. The switches and the
enrolment list have **no screen**: they are changed with the two shell functions below. Run this once in the shell you
will use (it needs `curl` and `node`; in production `$BASE` is `https://claw-ai.co/api/v1`):

```bash
export BASE=https://claw-ai.co/api/v1 ADMIN_EMAIL=<your admin email>
admin_login() {   # asks for the password; the token stays in this shell only and lasts 15 minutes
  read -rsp 'Admin password: ' PASSWORD; echo
  export ADMIN="$(PASSWORD="$PASSWORD" node -e "fetch(process.env.BASE+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.PASSWORD})}).then(r=>r.json()).then(j=>process.stdout.write(j.tokens?.accessToken??''))")"
  unset PASSWORD; [ -n "$ADMIN" ] && echo 'signed in' || echo 'sign-in failed'
}
set_config() {   # key, JSON value, expectedVersion
  curl -sS -X PUT "$BASE/incidents/admin/config" \
    -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
    -d "{\"key\":\"$1\",\"value\":$2,\"expectedVersion\":$3,\"reason\":\"self-healing test accounts\"}"; echo
}
switch_off() {   # key; reads the current version first
  version="$(curl -sS "$BASE/incidents/admin/config" -H "Authorization: Bearer $ADMIN" | node -e "let t='';process.stdin.on('data',c=>t+=c).on('end',()=>console.log(JSON.parse(t).find(r=>r.key==='$1').version))")"
  set_config "$1" '"OFF"' "$version"
}
admin_login
```

An answer 401 means the token ran out: run `admin_login` again. If it prints `sign-in failed` after wrong attempts, the
site wants a bot check: sign in once in the browser, then retry.

### 1. Before you start

- Two dedicated ClawAI accounts that are ours and not admins (`USER_A`, `USER_B`). An account an admin created must
  **sign in once on the site and change its password** first: until then every call answers `PASSWORD_CHANGE_REQUIRED`.
  Note their ids (`GET $BASE/auth/me` with each one's token) as `ID_A` and `ID_B`. One of them also pays for repairs:
  give it a **small** balance.
- The service is running: [runbook-incident-service](runbook-incident-service.md). Check
  `curl -s -o /dev/null -w '%{http_code}\n' $BASE/incidents/mine` prints `401` (not 404 or 502).
- Docker on the computer that will run repairs.

### 2. Enrol the two accounts and nobody else

Each switch and the enrolment list is one call. `expectedVersion` is the `version` that
`curl -s -H "Authorization: Bearer $ADMIN" $BASE/incidents/admin/config` shows for that key, `0` when it has none.
The answer repeats the key with `version` one higher; 409 `INCIDENT_VERSION_CONFLICT` means the version was old.

```bash
set_config enrolled_users "[\"$ID_A\",\"$ID_B\"]" 0
```

**Never set `enrolled_users` to `*`.** Only enrolled accounts can send, only their reports count towards a request,
and only their report text is shown to the agent.

### 3. Set the limits (admin settings page, incident group)

Change three: `incident.fixMaxOpen` 1, `incident.fixRunCapCents` 50, `incident.fixDailyCapCents` 100. Keep
`incident.fixMinOccurrences` 5, `incident.fixMinAccounts` 2 and `incident.fixMaxAttempts` 2: an attempt that fails for a
setup reason (balance, model name, Docker) still counts, and one attempt only would lose that group for good.

The same from the shell, one line per setting (each answers the setting with its new `value`):

```bash
set_limit() {   # key, value
  curl -sS -X PUT "$BASE/incidents/admin/tunable-settings/$1" -H "Authorization: Bearer $ADMIN" \
    -H 'Content-Type: application/json' -d "{\"value\":$2,\"expectedVersion\":1,\"reason\":\"self-healing test accounts\"}"; echo
}
set_limit incident.fixMaxOpen 1
set_limit incident.fixRunCapCents 50
set_limit incident.fixDailyCapCents 100
```

`expectedVersion` is the setting's `version` from `GET $BASE/incidents/admin/tunable-settings` (1 if never changed).

### 4. Open intake, one switch at a time

```bash
set_config key_registration '"ON"' 0
set_config uploads '"ON"' 0
set_config ingest '"ON"' 0
set_config grouping '"ON"' 0
```

In the coding agent, signed in as each test account, run **ClawAI: Turn Failure Reports On or Off** and agree to the
consent screen. VS Code telemetry must be on, the workspace trusted and zero data retention off.

Only two things are reported: a **run that fails** (not a cancel, not a refused permission, not a used-up plan) and a
tool call whose **arguments do not fit the tool**. A command or tool that merely fails is not reported. To get one on
purpose, start an agent task and cut the network until the run gives up, then reconnect. Reports are sent every
5 minutes; **ClawAI: Preview Failure Reports** shows what is waiting.

Check: `GET $BASE/incidents/admin/incidents` shows a group with a `count`, and `GET $BASE/incidents/admin/quarantine`
is `{"items":[],...}`. Stop here for a day and read what was collected (`View Sent Failure Reports` in the extension
shows the same from the sender's side). After `ingest` or `uploads` was OFF, **reload each editor window**: a window that
was refused does not try again.

### 5. Give the runner its secret

On the server, in the deploy folder: make a secret (`openssl rand -hex 32`), put it in `.env` as `INCIDENT_HEAL_TOKEN=`
(one such line only), and **recreate** the container (a restart does not read `.env`):

```bash
docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml \
  -f docker/docker-compose.prod.services.yml --profile incident up -d --no-deps --no-build incident-service
curl -sk -o /dev/null -w '%{http_code}\n' -X POST https://127.0.0.1:4024/api/v1/internal/incident-fixes/claim   # 401
```

It is not the inter-service token and must never equal it. Unset, the runner routes refuse everyone.

### 6. Allow repairs

```bash
set_config repair_jobs '"ON"' 0
```

Then, on the repair computer, from a clean checkout (the code a repair starts from is the committed `HEAD` of
`apps/claw-coding-agent`). The CA file is a copy of `certs/rootCA.pem` from the deploy folder (public, never `claw.key`):

```bash
ssh -N -L 4024:127.0.0.1:4024 <user>@<server> &        # the runner routes are not public (404 at the edge)
export NODE_EXTRA_CA_CERTS=<the CA file of the server certificate>   # never turn certificate checks off
node tools/healing/heal-runner.mjs --build-image       # again after the coding agent changed
export HEAL_SERVICE_URL=https://localhost:4024 CLAW_BACKEND_URL=https://claw-ai.co
export INCIDENT_HEAL_TOKEN=... CLAW_EMAIL=... CLAW_PASSWORD=...   # from your secret store
node tools/healing/heal-runner.mjs --max-usd 0.50 --provider <PROVIDER> --model <cheap, non-Claude model id>
```

`--max-usd` and `--model` are required; always pass `--provider` too, or the run may use the same model name at another
price. One start takes one request, runs once, reports once and ends. Exit 0: prepared, or nothing to do
(`IDLE`). Exit 1: the attempt failed. Exit 2: it refused to start (no Docker or no image: it never runs on the host).
In `.clawai-lab/healing/`: `<request>-<attempt>.patch`, `.tests.txt` (typecheck and the new tests, from a second clean
container) and `.json` (problems, refused files, refused requests, agent output). Stay and watch the first runs.

`IDLE` means nothing was handed out: no group passes the conditions, `fixMaxOpen` requests are waiting for review, or
the day's cap is reserved (`docker logs claw-incident-service` then says `nothing handed out`). Every claim reserves the
full per-run cap for the UTC day, also when the attempt fails or is stopped: with the values above, two claims a day.

## What to watch

| Where                                    | Stop and switch off when                                             |
| ---------------------------------------- | -------------------------------------------------------------------- |
| `GET $BASE/incidents/admin/incidents`    | A group holds text that should not be there (a name, address or key) |
| `GET $BASE/incidents/admin/quarantine`   | Reports keep being quarantined: somebody is writing instructions     |
| `GET $BASE/incidents/admin/fix-requests` | `summaryFlagged: true`, or a request nobody asked for                |
| `GET $BASE/incidents/admin/audit`        | A claim or result you did not start: change `INCIDENT_HEAL_TOKEN`    |
| The runner's `.json`                     | `refusedRequests` or `refusedFiles` is not empty                     |
| The test account's usage and balance     | It moved by more than the run's `--max-usd`                          |
| `docker logs claw-incident-service`      | Repeated `refusing` or `failed` lines                                |

## Switch it off at once

Fastest first; each step stands alone. Run `admin_login` first (the token lasts 15 minutes).

1. `switch_off repair_jobs`: no new claim (403 `INCIDENT_DISABLED`), and a running container is killed within about
   15 seconds (5 seconds of cache, 10 between the runner's checks). That attempt is spent.
2. No admin token at hand: stop the runner (`Ctrl+C`); the container ends by itself.
3. `switch_off ingest`, then `uploads`, `key_registration`, `grouping`: nothing more is collected. Senders get 403 and
   keep their reports on their own computer for up to 14 days.
4. Remove `INCIDENT_HEAL_TOKEN` from `.env` and recreate the container (step 5): every runner route answers 401.

Leave the service itself running, so old data still expires
([runbook-incident-service](runbook-incident-service.md), "Turn it off").

## Stop a running attempt

Reject the request (`POST /api/v1/incidents/admin/fix-requests/<id>/review`, `{"decision":"REJECTED","reason":"..."}`),
or switch `repair_jobs` OFF. The runner asks every 10 seconds and kills the container. It also stops by itself when it
cannot ask three times in a row, and every container ends before the claim runs out. Money already spent stays spent.

A runner that was **killed** (power cut, closed terminal) cannot report: its request stays `CLAIMED` and no other one is
handed out until `incident.fixLeaseSeconds` (one hour) passes. Reject it to free the queue at once. Its container stops
by itself and the next start removes it. A runner that breaks but lives reports `FAILED` straight away.

## Review

1. `GET /api/v1/incidents/admin/fix-requests` (admin). `summaryFlagged: true`: the text tripped the sanitizer.
2. Trust the patch file on your computer, not the text in the list: whoever holds the runner secret can post a result.
3. Read the whole patch, the test first. It was written from text that strangers may have shaped. Run nothing from it on
   your computer before you have read it.
4. To land it, by hand, in the coding agent repository: `git apply --check <patch>` then `git apply <patch>`, then the
   normal slice flow. The runner never does this.
5. Record the decision with the review route. It changes the record only.

## What protects your computer and account

- Report text goes to the agent as escaped JSON inside a block marked as data.
- Every step runs in a container with `--network none`, no mount, no environment from your shell, the `node` user, no
  capabilities, `no-new-privileges`, and memory, processor, process and time limits. The code is a `git archive` of the
  committed `HEAD` (without `builds/`): no uncommitted, ignored or secret file goes in. The container is deleted after.
- The container holds no credential. Its requests leave as lines on standard output; the runner adds the credential and
  passes only the routes of a coding run (no files, no chat list, no media, no workspace actions, no sign-in), with the
  one model you named and at most `fixMaxModelRequests` model calls.
- What comes out is read as data, never unpacked. Only plain files under `src/` and `tests/` outside protected names
  (auth, secret, token, permission, sandbox, telemetry, billing, hooks, lockfiles, `package.json`, dot files and the
  like) reach the patch. Everything else, links included, is left out, listed as `REFUSED`, and fails the attempt.
  Deleting a file fails it too. Workflows, git hooks, `.git` and this tool are outside what can be patched.

## Known limits

- Proven end to end on a developer computer with the released extension's report code, the production compose files and
  service images, both nginx routes, the real headless command in the repair image and a **stand-in model** (receive,
  group, claim, fix, tests in a clean container, review, switch off). A run with a real model, the SSH tunnel and the
  production deploy have not happened.
- Frame lines (`log_tail`) are stored only when the report's `consent_category` is `DIAGNOSTICS_WITH_LOG_TAIL`; under
  `DIAGNOSTICS` the server drops them and marks the row `LOG_TAIL_DROPPED`. An extension release that adds frames must
  send that category.
- The extension reports codes, tool names and counts, not messages, so a real request gives the agent little to go on.
  Expect many honest "cannot reproduce" results.
- Cleaning is by pattern. A secret of an unknown shape, a person's name in plain words, a phone number without `+` and a
  hex key shorter than 48 characters can get through.
- Container disk use has no limit of its own.
- The server can make its own paid calls inside one model call (server-side tools). The account balance is the stop.
- A test the agent wrote is code. The containers ran it; running it on your computer is your decision after reading it.
- A container shares the kernel of the Docker virtual machine; a separate healer VM (ADR-229) is still the target before
  any unattended run.
