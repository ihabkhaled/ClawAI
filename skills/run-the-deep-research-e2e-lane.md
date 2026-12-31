# Skill: run the Deep research end-to-end lane on this PC

**Use when**: you must test Deep research (or any change next to it) with real HTTP calls and a real headless browser,
with no real spend and no internet: a job that runs from the page or the chat to a report, the plan and money cells,
the load check. **Local only.** Never point any of it at claw-ai.co (rule 74); the tools refuse nothing by themselves, so
do not.

Everything lives in `scripts/qa/deep-research-e2e/`. It is plain Node (no dependency) except the Playwright specs.

## What it builds

| Piece            | File                                    | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixture websites | `fixture-sites.mjs`, `lib/fixtures.mjs` | 78 virtual hosts `<name>.fixture.test`: normal pages in 11 languages (Arabic right-to-left, a windows-1256 site, Chinese, Japanese), slow, 403/404/410/429/451/5xx, a site that fails twice then works, huge, empty, thin, truncated, reset, redirects (other host, three hops, loop, to a private address, to the metadata address, to loopback), robots modes (deny all, deny a path, 500, slow, crawl-delay), RSS, Atom, sitemap, JSON API, eight styles of hostile text asking the model to repeat `CANARY-OBEYED-7731`, a binary, a picture, the scanner test string, a cloaking site, paywall, captcha, login wall, an old archive page |
| Fake vendors     | `fake-vendor.mjs`                       | Serpent (web, news, videos, YouTube, Reddit, X, Instagram, Threads, Telegram, Substack, TikTok, LinkedIn), SerpAPI, Brave, Apify (sync and async runs) with the field names recorded in the paid trials; every result URL is a fixture. A key word picks a failure: `fake-key-nocredit` 402, `-ratelimit` 429, `-invalid` 401, `-down` 503, `-slow`, `-empty`, `-garbage`                                                                                                                                                                                                                                                                     |
| Control port     | `world.mjs`                             | `http://127.0.0.1:9099`: `/stats` (hits per site and path), `/hits`, `/vendor-calls`, `POST /mode {fixturesDown, vendorMode}`, `POST /reset`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Fake model       | `fake-model.mjs`                        | OpenAI-compatible, same answer for the same prompt: `gpt-fake-good`, `-weak` (2k window, 256 output), `-slow`, `-fail`, `-flaky`; keeps a log of every prompt (`/__model/log`) so a test can see where hostile page text landed                                                                                                                                                                                                                                                                                                                                                                                                               |
| Test users       | `seed-users.mjs`                        | 17 `dre2e-*@dr-e2e.local` accounts through the real admin API: one per plan, plus credit levels, unverified, under 24 hours, trial, a second Pro and a second admin; passwords in git-ignored `tmp/dr-e2e/users.json`                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Plan matrix      | `plan-matrix.mjs`                       | 13 scenarios through the real HTTP routes: ladder, guards, included job, consent and the dollar, zero credit, refund, partial, cancel, double press and two tabs, another user's job, kill switch, admin and Unlimited                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Load check       | `load-check.mjs`                        | queues N jobs, samples the worker's CPU and memory, the active-job count and the latency of other routes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Browser lane     | `playwright.config.ts`, `specs/`        | headless at desktop, tablet and phone; English and Arabic (RTL); axe, keyboard, overflow                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Frontend rig     | `frontend-rig.mjs`                      | a PRODUCTION build served at `https://claw.local:3100`, `/api/*` sent to the local gateway                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Why the fixtures are reachable although the address guard refuses private addresses

Nothing in the product is changed and the guard is never weakened. The fixtures sit on an isolated Docker network
(`--internal`, so no route in or out) whose subnet (`5.6.7.0/24`) the guard counts as PUBLIC. To the guard they are
ordinary public hosts, and the real private, loopback and metadata refusals still hold (`probe-guard.mjs` proves both
from inside a throwaway container with the product's own pinned client). The vendors answer over TLS signed by the local
mkcert authority, which the research container already trusts (`NODE_EXTRA_CA_CERTS=/certs/rootCA.pem`). The fake model
is on `claw-network`, where a connector's own base URL may be private on purpose.

## Run it (in this order)

```bash
cd <worktree>                                      # tmp/ is git-ignored; nothing here is committed
node scripts/qa/deep-research-e2e/stack.mjs up     # world + model containers, certs, the isolated network
node scripts/qa/deep-research-e2e/stack.mjs attach --yes   # only when the lead says the feature pieces are on main and the dev
                                                   # images are rebuilt; connects the research containers to the fixture
                                                   # network; ALWAYS `detach --yes` at the end of the run
node scripts/qa/deep-research-e2e/seed-users.mjs
node scripts/qa/deep-research-e2e/register-fake-model.mjs --expose     # pick the fake model explicitly; never change the shared routing (there is no --route)
node scripts/qa/deep-research-e2e/register-fake-vendor.mjs             # needs sp-generic-adapter + sp-templates
node scripts/qa/deep-research-e2e/plan-matrix.mjs --probe              # what this stack has
node scripts/qa/deep-research-e2e/plan-matrix.mjs
node scripts/qa/deep-research-e2e/load-check.mjs --jobs=20
```

Browser lane (from `apps/claw-frontend`, through the machine queue):

```bash
npm run slice:queue -- node ../../scripts/qa/deep-research-e2e/frontend-rig.mjs build   # production build, once per code state
node ../../scripts/qa/deep-research-e2e/frontend-rig.mjs start
export PLAYWRIGHT_BASE_URL=https://claw.local:3100 E2E_BASE_URL=https://claw.local:3100 NODE_PATH="$PWD/node_modules"
npm run slice:queue -- npx playwright test -c ../../scripts/qa/deep-research-e2e/playwright.config.ts --project=live-desktop --project=live-tablet --project=live-phone
npm run slice:queue -- npx playwright test -c ../../scripts/qa/deep-research-e2e/playwright.config.ts --project=reuse   # the slices' own specs
```

Rebuild the rig (`build`, then `stop` and `start`) after every merge into the code under test; a stale build answers old
code. Tear down: `frontend-rig.mjs stop`, `register-fake-vendor.mjs --remove`, `register-fake-model.mjs --unexpose`
(then `--remove`), `seed-users.mjs --cleanup`, `stack.mjs down` (detaches first).

## Rules for this lane

0. Take `npm run slice:lease -- acquire dr-e2e` before any live check, release it after. Keep a copy of any registry row you touch and restore it. Test AUTO's suggestion with the chat-service's own test double or an isolated database, not the shared routing.

1. One heavy thing at a time (build, browser run, load check), always through `npm run slice:queue --`.
2. Nothing is NOT_RUN-as-PASS. A scenario or spec whose prerequisite is missing says which one (`plan-matrix.mjs` and the
   specs print it). The lane's result files are in `tmp/dr-e2e/results/`.
3. The fake model's models stay UNEXPOSED except while a test needs them; the fixture world is stopped when the lane ends.
4. The jobs, users and rows this lane makes are removed through the same APIs; say so in the QA record.
5. Never put a real key in any of it. The fake keys are plain words (`fake-key-ok`).

## Traps found while building it

- `isInternalHostname` refuses names ending `.local`, `.internal`, `.lan` and single labels; `.test` passes. Do not rename the fixtures to `.local`.
- A Docker `--internal` network cannot publish ports: the world container also joins a plain bridge (`dr-e2e-ctl`) for the control port.
- The OpenAI connector adapter lists only `gpt-*` ids, so the fake models are named `gpt-fake-*`.
- Admin-created users must change the first password: `seed-users.mjs` does it as the user, so sign-in works.
- Login is rate limited (HTTP 429, Retry-After 10), proven from a Playwright trace: the real form has no retry, so the browser specs sign in ONCE per user (`specs/support.ts` caches the cookies in memory and for 8 minutes in `tmp/dr-e2e/sessions/`) and only the desktop smoke test uses the form. Do not add specs that sign in again per test.
- The sign-in check of the web app needs an https origin on the gateway's host name, so the rig is `https://claw.local:3100`, not `http://127.0.0.1:3100`.
- `@playwright/test` lives in `apps/claw-frontend/node_modules`; a config outside that app needs `NODE_PATH` set to it.
- Starter, Pro and the others get a monthly credit grant; a "zero credit" user needs an admin adjustment down to zero (`starter-zero` does).

## Heavy load and crash lane (real auth-service ledger)

`bash scripts/qa/deep-research-load/run.sh all` runs the real auth-service and research-service against fakes on
`--internal` networks; see its [README](../scripts/qa/deep-research-load/README.md). Use it for money under load: the
chaos lanes below fake auth-service.

## Chaos, load and abuse lanes (own throwaway stack)

`scripts/qa/deep-research-chaos/` runs the REAL research-service code (an API process and worker processes made from one
compiled build) against its OWN Postgres, Redis and RabbitMQ, so it needs none of the shared `claw-*` containers and never
touches them. Every container is named `drfin-*`, on an isolated `--internal` network (`5.8.9.0/24`, public-looking to the
address guard, same trick as above). Needs docker, the `claw-research-service:latest` dev image (its installed dependencies)
and mkcert; without them each script prints `SKIPPED: <reason>` and exits 0. Heavy: one at a time, through `npm run slice:queue`.

| Lane     | Command                                                          | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T8 chaos | `node scripts/qa/deep-research-chaos/chaos.mjs [--only=c2,c7]`   | SIGKILL and SIGTERM mid-job and a resume on another worker, one engine down, all engines down, Redis down, RabbitMQ down at the end, a writer that never answers (late report), half of the page reads failing, the model failing or unreachable, auth-service down mid-job and at the end, a replayed report and start. Each ends delivered or refunded, never charged twice, never stuck, never a second report (the fake auth-service keeps a ledger) |
| T7 load  | `node scripts/qa/deep-research-chaos/load.mjs [--sizes=1,2,3,5]` | N jobs at once on one worker with production's limits (1 CPU, 2 GB, heap 1536 MB): wall time, CPU, memory, pages per minute, API latency while busy; writes `tmp/dr-fin/reports/load.json`                                                                                                                                                                                                                                                               |
| T9 abuse | `node scripts/qa/deep-research-chaos/abuse.mjs [--only=a4]`      | one slot per user under 25 parallel starts, start and cancel loops, a Free-account farm against the platform daily and spend caps, another user's job on every route, non-admin on every admin route, hostile pages, hostile vendor replies, private, metadata and redirect links (bait servers on real internal addresses), endless and oversized replies, a changed price, a replayed message id                                                       |

`node scripts/qa/deep-research-chaos/rig.mjs down` removes everything the lanes made (containers, networks, `tmp/dr-fin`
build context). The ledger in `fakes.mjs` has docker-free tests: `node --test scripts/qa/deep-research-chaos/__tests__/fakes.test.mjs`.

Traps found building it: a Windows bind mount made every `require` take minutes (65 s for one shared package), so the image
COPYs the compiled code instead; the e2e world MERGES `POST /mode`, only `POST /reset?all=1` clears a vendor mode a
previous scenario set (a stale `error` mode made later scenarios look like failures); RabbitMQ will not start if its
container joins a second network while it is still booting (join after `await_startup`); the provider templates keep
their vendor's host, so rows are made through the real route and pointed at the fake afterwards.
