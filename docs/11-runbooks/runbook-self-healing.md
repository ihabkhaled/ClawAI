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

## Switch it on for our own test accounts

1. Intake on and working: [runbook-incident-service](runbook-incident-service.md). Apply the database migration (the
   deploy does it).
2. Make a secret of at least 32 characters (`openssl rand -hex 32`). Put it in the server `.env` as
   `INCIDENT_HEAL_TOKEN` and restart `incident-service`. Without it the runner routes answer 401. It is not the
   inter-service token and must never equal it.
3. Admin settings: enrol **only the ids of our test accounts** (`enrolled_users`, never `*`), then switch `ingest`,
   `uploads`, `key_registration`, `grouping` and `repair_jobs` ON. To try with a single test account set
   `incident.fixMinAccounts` to 1 and put it back afterwards.
4. Reach the service from your computer. Its runner routes are under `/api/v1/internal/`, which the public edge answers
   with 404: in production open an SSH tunnel to port 4024 of the server (bound to 127.0.0.1); in development it is
   `https://localhost:4024`. The certificate is our own: set `NODE_EXTRA_CA_CERTS` to the CA file. Never turn
   certificate checks off.

## Run one repair

Needs Docker running and the image. Build it once, and again after the coding agent changed (this is the only step with a
network; it runs no agent):

```bash
node tools/healing/heal-runner.mjs --build-image
```

Then:

```bash
export INCIDENT_HEAL_TOKEN=...            # from your secret store, never typed into a file of the repository
export HEAL_SERVICE_URL=https://localhost:4024
export CLAW_EMAIL=... CLAW_PASSWORD=...   # the dedicated test account (or CLAW_TOKEN)
export CLAW_BACKEND_URL=https://claw-ai.co
node tools/healing/heal-runner.mjs --max-usd 1.00 --model <cheap model id>
```

`--max-usd` and `--model` are required. It takes one request, runs once, reports once and ends. Exit 0: prepared, or
nothing to do. Exit 1: the attempt failed. Exit 2: it refused to start (no Docker or no image: it never runs on the host).

In `.clawai-lab/healing/`: `<request>-<attempt>.patch`, `.tests.txt` (typecheck and the new tests, from a second clean
container) and `.json` (problems, refused files, refused requests, agent output).

## Stop a running attempt

Reject the request (`POST /api/v1/incidents/admin/fix-requests/<id>/review`, `{"decision":"REJECTED","reason":"..."}`),
or switch `repair_jobs` OFF. The runner asks every 10 seconds and kills the container. It also stops by itself when it
cannot ask three times in a row, and every container ends before the claim runs out. Money already spent stays spent.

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

- Proven with a hostile stand-in agent in real containers, and with the real headless command up to its first chat call.
  A full run with a real model has not happened.
- Container disk use has no limit of its own.
- The server can make its own paid calls inside one model call (server-side tools). The account balance is the stop.
- A test the agent wrote is code. The containers ran it; running it on your computer is your decision after reading it.
- A container shares the kernel of the Docker virtual machine; a separate healer VM (ADR-229) is still the target before
  any unattended run.

## Switch it off

`repair_jobs` OFF stops new claims (403) and running attempts. Removing `INCIDENT_HEAL_TOKEN` and restarting refuses all
runner routes.
