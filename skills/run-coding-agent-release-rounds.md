# Run the coding-agent release rounds

Proving a ClawAI Coding Agent release actually codes, against a live stack.
Enforces [`rules/53-coding-agent-release-rounds.md`](../rules/53-coding-agent-release-rounds.md).

## When

After every coding-agent release, and before claiming any coding-agent feature
is delivered.

## 1. The stack has to be real, and it is usually the stack that is broken

```bash
docker ps --format "{{.Names}}\t{{.Status}}" | head -20
curl -sk -o /dev/null -w "%{http_code}\n" https://claw.local/api/v1/health
```

A `502` on an API path means a service is up but not serving. Read its log:

```bash
docker logs --tail 30 claw-<service>
```

**The failure you will hit most often** is a service that cannot compile because
another workspace added a symbol to a `@claw/shared-*` package. Dev containers
carry a **baked copy** of `packages/*/dist`, so the container compiles against
yesterday's package and reports `has no exported member` or
`does not provide an export named`. Repair without touching anyone's source:

```bash
for p in shared-constants shared-auth shared-types shared-utilities shared-entitlements shared-rabbitmq; do
  (cd packages/$p && npm run build)
done
for c in $(docker ps --format '{{.Names}}' | grep '^claw-' | grep -vE 'pg-|mongodb|rabbitmq|redis|nginx|log-shipper|frontend|clamav|comfyui'); do
  for p in shared-constants shared-auth shared-types shared-utilities shared-entitlements shared-rabbitmq; do
    docker exec "$c" sh -c "[ -d /app/packages/$p/dist ]" && docker cp packages/$p/dist/. "$c":/app/packages/$p/dist/
  done
done
docker restart claw-<service>
```

`docker exec <c> test -d …` silently fails — `test` is not a binary in these
images. Use `sh -c '[ -d … ]'`.

## 2. Find the models that can actually be tested

The connector catalogue is `/connectors/available-models`, **not** `/models`
(that path is the connector service's, and 404s for a catalogue query).

```bash
T=$(curl -sk -X POST https://claw.local/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@claw.local","password":"$ADMIN_PASSWORD"}' \
  | python -c "import sys,json;print(json.load(sys.stdin)['tokens']['accessToken'])")
curl -sk "https://claw.local/api/v1/connectors/available-models" -H "Authorization: Bearer $T" \
  | python -c "
import sys,json
rows=json.load(sys.stdin)
rows=rows if isinstance(rows,list) else rows.get('data',[])
for m in rows:
    if 'OLLAMA' in str(m.get('provider','')).upper() and m.get('supportsTools'):
        print(m['modelKey'])
"
```

Only `supportsTools` models can run a round. A model without tools will answer
politely and touch nothing, which looks like an agent defect and is not one.

## 3. Run the rounds

```bash
# from the ClawAI repository root (the script lives in the coding-agent submodule)
NODE_OPTIONS=--use-system-ca \
CLAW_LIVE_EMAIL=admin@claw.local CLAW_LIVE_PASSWORD="$ADMIN_PASSWORD" \
node apps/claw-coding-agent/scripts/live-rounds.mjs --models=kimi-k3,glm-5.2,... --repeat=3 --json=rounds.json
```

`NODE_OPTIONS=--use-system-ca` is required: `claw.local` uses a locally trusted
certificate, and Node fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE` without it.

Flags: `--models=`, `--scenarios=`, `--repeat=`, `--json=`.

**The default is the core eight, not all fifteen.** The full matrix took long
enough that it stopped being run after every change, and a lane that is skipped
proves nothing. The core set keeps one scenario per capability — edit, command,
git, end-to-end delivery, a markdown plan, memory within a thread and across
threads, research, and the workspace boundary — preferring the composite
scenario wherever one covers several, and keeping every currently-red scenario
so that dropping a scenario can never be how a gap disappears.

```bash
node apps/claw-coding-agent/scripts/live-rounds.mjs --scenarios=all        # the full fifteen
node apps/claw-coding-agent/scripts/live-rounds.mjs --scenarios=git-commit # exactly these
```

Note the plural. `--scenario=` is not a flag; it is ignored in silence and the
whole set runs, which reads as "my filter did nothing" only if you count the
rows.

## 4. Triage what fails

| Symptom                        | What it means                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| `0 tools` and a fluent answer  | the model replied instead of acting — record the rate, retry before blaming the product |
| tool calls, empty workspace    | a real product defect: the run reported success and delivered nothing                   |
| `run.failed` on one model only | a model limitation; keep the round and record which model                               |
| every model fails one scenario | the prompt or the tool contract, not the models                                         |

Re-run a single failing pair before concluding anything:

```bash
node apps/claw-coding-agent/scripts/live-rounds.mjs --models=kimi-k3 --scenarios=apply-markdown-plan --repeat=5
```

An intermittent failure is a finding in its own right. Record the rate; never
let a green retry erase it.

## 5. Never do this

Never relax an assertion to make a round pass, and never grade a round by the
run's own report. The assertion reads the workspace — that is the only thing
that separates a coding agent from a chat window.

## 6. Landing the release (two gates that failed on 1.80.0)

The extension repo's `Release` workflow runs on every push to main and fails
fast on two things that CI on the PR does not check:

1. **A new version.** `package.json` (plus `package-lock.json` twice, README and
   CHANGELOG) must move before the push; `v<version>` already existing fails
   "Require a new version".
2. **Committed build assets.** `builds/clawai-coding-agent-<version>.{vsix,cdx.json,spdx.json,provenance.json}`
   and their `.sha256` files must be in git. `builds/` is gitignored, so use
   `git add -f`. Generate them in the coding-agent repo with `npm run package` then `npm run supply-chain`
   (the latter needs a clean tree, so commit the version bump first).

Order: bump + changelog PR → `package` + `supply-chain` → `git add -f` assets PR
→ merge → read the Release run for that merge commit (`gh run list --commit`),
not "the latest run", which can still be the previous failure. The extension
repo's pre-push hook runs the full gate and outlives a foreground tool timeout;
push as a background task. `OVSX_PAT` unset means Open VSX is skipped, not failed.

## 7. What 1.81.0 and 1.82.0 added to the landing list

- **Run the coding agent's whole `npm run check`, not a chosen subset.** 1.82.0 went red in CI
  on two steps that were skipped locally: `coverage:scope` (every new
  `src/core/runtime/*` file must be in `vitest.config.ts` `coverage.include`)
  and `package:audit` (every contributed command id must appear in a file that
  calls `registerCommand`). `l10n:verify` diffs against git, so it passes only
  once the regenerated locale files are staged.
  `coverage:scope` reads `git ls-files`, so it passes on an unstaged new
  `src/core/runtime/*` file and fails in CI (1.83.0). Run it after `git add`.
- **A push that hangs with no output is Git Credential Manager** waiting on a
  hidden sign-in window, not the hook. Push with
  `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin HEAD:main`.
  The extension checkout has no `.husky/_`, so no hook runs there at all; the
  local gates are the only gate before CI.
- **A backend Prisma migration crashes its dev container** the moment it lands
  on main: the container compiles main's `src` and the new client queries a
  column the dev database does not have (`ColumnNotFound`). `docker restart
<service>` runs the entrypoint's `prisma7 migrate deploy`; confirm the row in
  `_prisma_migrations` before running live rounds.
- **Many agents in one worktree:** give every agent the same shared-file rules
  (small edits, no reformat, no git), then gate once at the end. Expect three
  collisions to fix by hand: files pushed over `max-lines`, a shared
  translation table whose keys and values drift out of step, and duplicate
  helpers two agents each added.
