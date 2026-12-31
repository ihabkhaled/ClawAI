# Skill — Verify a batch live (API + Playwright)

**Use when**: you are about to call any batch done. Every batch, every fix.

**Governing rule**: [rules/44](../rules/44-live-verification-before-done.md)

**Companion**: [skills/run-the-qa-team.md](run-the-qa-team.md) — the full QA walk
(every hat, the RBAC/plan lane, the responsive matrix, the evidence block) under
[rules/49](../rules/49-qa-team-discipline-and-test-evidence.md). This file is the
mechanics: is the stack running your code, and how to drive each lane.

---

## 0. Is the stack up, and is it running YOUR code?

```bash
docker ps --format "{{.Names}}\t{{.Status}}" | grep -E "frontend|auth|connector"
```

Anything not `healthy` invalidates the run. A crash-looping service reads as "my
feature is broken".

**Restart vs recreate vs rebuild** decides whether your edit is even in there:

| You changed                                          | You need                                   |
| ---------------------------------------------------- | ------------------------------------------ |
| a `src/**` file in a dev container                   | `docker restart <svc>` (bind-mounted)      |
| a runtime `.env` value                               | `./scripts/claw.sh service:recreate <svc>` |
| a `NEXT_PUBLIC_*`, a shared package, or a dependency | `./scripts/claw.sh service:rebuild <svc>`  |

A shared-package change that is only restarted shows up as a silent crash-loop,
or worse as old behaviour: the image BAKES `node_modules` and the shared
packages while bind-mounting only `src`, so the container keeps running the
stale `dist`. Symptom to recognise: `ERR_MODULE_NOT_FOUND` on
`packages/shared-*/dist/<file>`, or a `TS2305: has no exported member` for a
symbol you just added to a shared package.

Confirm the source actually landed:

```bash
MSYS_NO_PATHCONV=1 docker exec claw-frontend sh -c 'grep -n "MY_NEW_SYMBOL" /app/apps/claw-frontend/src/...'
```

## 1. API lane

Real service, real TLS, real payloads. `https://claw.local/api/v1/...`.

```bash
# Status + body
curl -sk -X POST https://claw.local/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"...","password":"..."}' -w "\nHTTP=%{http_code}\n"

# Timing, when the contract is "these must be indistinguishable".
# One sample is noise — loop, and compare averages.
for i in 1 2 3 4 5; do
  curl -sk -o /dev/null -X POST ... -w "unknown %{time_total}\n"
  curl -sk -o /dev/null -X POST ... -w "known   %{time_total}\n"
done
```

**Build real fixtures rather than asserting against seeds.** Register a throwaway
account to get a genuine `PENDING` row; do not assume one exists.

**A stateful contract needs a second call after real time has passed.** A
cooldown that answers `60` twice tells you nothing; `60` then `47` proves the
window exists.

Log in for authenticated routes — the token is at `tokens.accessToken`, **not**
`accessToken`:

```bash
TOKEN=$(curl -sk -X POST https://claw.local/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@claw.local","password":"$ADMIN_PASSWORD"}' | jq -r '.tokens.accessToken')
```

## 2. Browser lane

**Always start here, or you will debug a cache:**

```js
const regs = await navigator.serviceWorker.getRegistrations();
for (const r of regs) await r.unregister();
for (const k of await caches.keys()) await caches.delete(k);
```

Then reload and **prove the new code is present before measuring behaviour**.
For a visual change, read the live DOM — never the source file:

```js
const b = [...document.querySelectorAll('button')].find((x) => /Send again/.test(x.textContent));
getComputedStyle(b).columnGap; // "normal" means your class never arrived
b.className; // does it contain what you added?
b.disabled;
```

Note the URL shape: routes are locale-prefixed, so `/check-email` redirects to
`/en/check-email`. Assert against the final URL.

Then drive the flow — fill, click, read the accessibility snapshot — and check
every state from rule 44 §5, not just the happy one.

Responsive and RTL, when layout or i18n moved:

```js
await page.setViewportSize({ width: 390, height: 844 }); // phone
await page.setViewportSize({ width: 820, height: 1180 }); // tablet
await page.setViewportSize({ width: 1440, height: 900 }); // desktop
```

plus `/ar/...` for a right-to-left pass.

## 3. Write down what you saw

Copy the observed values into the batch report. Not "verified" — the numbers:

> `60 → 47` after 13 s, same address; different address `60`; unknown address
> limited identically. Login: unknown 0.0708 s vs known 0.0692 s over 5 samples.

## 4. Start the built service image once, before the push

Needed by [rule 44 §7](../rules/44-live-verification-before-done.md): a Nest module, guard, provider or shared package
of a service changed.

1. Run the start spec: `npx vitest run src/app/__tests__/app-di.spec.ts` in the service folder.
2. From the repository root, with Docker running and `certs/` installed (`scripts/install-tls.sh` or `.ps1`):

   ```bash
   node tools/qa/start-service-image.mjs agent-service
   ```

   It builds the production image with the Node version of `.nvmrc`, starts throwaway Postgres, Redis, RabbitMQ (and
   MongoDB when the service needs it) on an internal network, starts the service with secrets made for this run, and
   runs the health command of the production compose file. It publishes no port, reads no `.env`, and removes only what
   it created.

3. Read the last line. `PASS` (exit 0): go on. `FAIL` (exit 1): the start error lines are above it; repair, run again.
   Exit 2: the check itself could not run (build failure, a store not ready), so nothing is proven.

| Option             | Use                                                                           |
| ------------------ | ----------------------------------------------------------------------------- |
| `--skip-build`     | Start the image of the last run again                                         |
| `--env NAME=VALUE` | A required variable the script cannot make up (it prints a `note:` naming it) |
| `--context <dir>`  | Build from a copy of the repository, for example to prove the check can fail  |
| `--timeout <s>`    | Longer wait for the health answer (default 180 seconds)                       |

It does not prove behaviour: other services are not running, so their URLs point nowhere.

## Failure modes this exists to catch

- **A route resolving to `/undefined`** — a stale chunk, not a code bug.
- **A class missing from the DOM** while present in the file.
- **A cooldown that never actually ticks** because Redis was unreachable and the
  code failed open.
- **A page that works signed out and breaks signed in** (or the reverse).
- **A translated string that renders as the raw key** — `t()` is not type-safe
  against `TranslationDictionary`.
- **RTL layout collapsing** on `ar`/`fa` while `en` looks perfect.

## Order of work

This is a lane, not the whole workflow. Plan, split, collect, fix, push and smoke check as in
[rules/48, Parallel test rounds](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds).
