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

## Go live, for our own test accounts only

Do the steps in this order; each one has a check. Nothing before step 6 can spend money. In production `$BASE` is
`https://claw-ai.co/api/v1` and `$ADMIN` is an admin's access token, kept in your shell and never written to a file.

### 1. Before you start

- Two dedicated ClawAI accounts that are ours and not admins (`USER_A`, `USER_B`). Note their ids
  (`GET $BASE/auth/me` with each one's token). One of them also pays for repairs: give it a **small** balance.
- The service is running: [runbook-incident-service](runbook-incident-service.md). Check
  `curl -s -o /dev/null -w '%{http_code}\n' $BASE/incidents/mine` prints `401` (not 404 or 502).
- Docker on the computer that will run repairs.

### 2. Enrol the two accounts and nobody else

Each switch and the enrolment list is one call. `expectedVersion` is the `version` that
`curl -s -H "Authorization: Bearer $ADMIN" $BASE/incidents/admin/config` shows for that key, `0` when it has none.

```bash
set_config() {   # key, JSON value, expectedVersion
  curl -sS -X PUT "$BASE/incidents/admin/config" \
    -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
    -d "{\"key\":\"$1\",\"value\":$2,\"expectedVersion\":$3,\"reason\":\"self-healing test accounts\"}"
}
set_config enrolled_users "[\"$ID_A\",\"$ID_B\"]" 0
```

**Never set `enrolled_users` to `*`.** Only enrolled accounts can send, only their reports count towards a request,
and only their report text is shown to the agent.

### 3. Set the limits (admin settings page, incident group)

Leave the defaults except: `incident.fixMaxOpen` 1, `incident.fixMaxAttempts` 1, `incident.fixRunCapCents` 50,
`incident.fixDailyCapCents` 100. Keep `incident.fixMinOccurrences` 5 and `incident.fixMinAccounts` 2.

### 4. Open intake, one switch at a time

```bash
set_config key_registration '"ON"' 0
set_config uploads '"ON"' 0
set_config ingest '"ON"' 0
set_config grouping '"ON"' 0
```

In the coding agent, signed in as each test account, run **ClawAI: Turn Failure Reports On or Off** and agree to the
consent screen. VS Code telemetry must be on and zero data retention off.

Check after making a tool call fail on purpose: `GET $BASE/incidents/admin/incidents` shows a group within a few
minutes, and `GET $BASE/incidents/admin/quarantine` is empty. Stop here for a day and read what was collected
(`View Sent Failure Reports` in the extension shows the same from the sender's side).

### 5. Give the runner its secret

On the server: make a secret (`openssl rand -hex 32`), put it in the `.env` file of the deploy folder as `INCIDENT_HEAL_TOKEN=`, and
**recreate** the container (a restart does not read `.env`):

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

Then, on the repair computer, from a clean checkout:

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

Fastest first; each step stands alone.

1. `set_config repair_jobs '"OFF"' <version>`: no new claim, and a running container is killed within about 15 seconds
   (5 seconds of cache, 10 between the runner's checks).
2. No admin token at hand: stop the runner (`Ctrl+C`); the container ends with it.
3. `set_config ingest '"OFF"' <version>`, then `uploads`, `key_registration`, `grouping`: nothing more is collected.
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

- Proven end to end on a developer computer with the real headless command in the real image and a **stand-in model**
  (receive, clean, group, claim, fix, tests in a clean container, review). A run with a real model has not happened.
- The extension reports codes, tool names and counts, not messages, so a real request gives the agent little to go on.
  Expect many honest "cannot reproduce" results.
- Cleaning is by pattern. A secret of an unknown shape, a person's name in plain words, a phone number without `+` and a
  hex key shorter than 48 characters can get through.
- Container disk use has no limit of its own.
- The server can make its own paid calls inside one model call (server-side tools). The account balance is the stop.
- A test the agent wrote is code. The containers ran it; running it on your computer is your decision after reading it.
- A container shares the kernel of the Docker virtual machine; a separate healer VM (ADR-229) is still the target before
  any unattended run.
