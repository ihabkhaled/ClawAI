# Load-bearing facts that surprise people

Review when: the code behind a listed fact changes.

Short facts that cost an agent hours when missed. Each links to its canonical
home; this page only collects them. Routed from [`AGENTS.md`](../AGENTS.md).

- **TypeScript compiles with TypeScript 7** — the `typescript7` npm alias, run
  through `tools/typescript/run-ts7.mjs` — plus `tsc-alias`; not `nest build`.
  `npm run build` / `npm run typecheck` wrap it per workspace. `typescript` stays 6.0.3
  only because the typescript-eslint rule library (loaded by the Oxlint plugins) caps its peer below 6.1
  ([rules/48](../rules/48-lint-and-test-only-what-changed.md#typescript-runs-side-by-side-deliberately)).
- **A connector model can be EXPOSED yet hidden from chat** when its kind is not CHAT (TOOL, EMBEDDING, ...;
  e.g. `models/gemini-decision-1`). Use the admin "Why hidden?" diagnostic; never re-expose it as a "fix"
  ([connector CLAUDE.md](../apps/claw-connector-service/CLAUDE.md)).
- **Docker images are `node:<.nvmrc>-bookworm-slim`** (glibc), not Alpine — the
  TypeScript 7 compiler and llama.cpp binaries are not musl-compatible.
- **The Node version is written only in `.nvmrc`** (`npm run node:bump -- x.y.z`,
  [rules/80](../rules/80-the-node-version-lives-in-one-place.md)); no Dockerfile,
  compose file, workflow or script names one.
- **`./scripts/claw.sh up` is the only supported way to start the stack.** It
  stitches the split compose files and applies the right GPU overlay.
- **Prices are never environment variables.** They live in `PlanPriceVersion`
  rows; a price change creates a new immutable version
  ([rules/28](../rules/28-billing-integrity-and-api-contracts.md)).
- **Money is integer minor units; provider cost is integer micro-USD.** Floating
  point is banned in every billing path.
- **`null` means unlimited, `0` means disabled.** They are not interchangeable.
- **A gateway is enabled only when its whole credential set is present.** A blank
  value in `.env` means unset, not empty string.
- **`t()` is not type-safe against `TranslationDictionary`.** A wrong key compiles
  and renders the raw key — check the key chain in `i18n.types.ts`
  ([rules/20](../rules/20-i18n-and-user-facing-messages.md)).
- **Generated artifacts are a hard gate.** `.ai/**`, workspace `AGENTS.md`, the
  per-model routers and the inventory snapshot are generated; the pre-commit hook
  regenerates and stages them ([rules/24](../rules/24-generated-files-and-knowledge-freshness.md)).
- **`deprecated-prisma7-migrations/` is reference only.** The old Prisma 7 history at each Prisma service root is never
  run, edited, added to, copied into an image or named by a script ([rules/52](../rules/52-every-schema-ships-a-migration.md)).
- **A dev container emits its Prisma client at start.** After a `contract.prisma`
  change restart it, or its stale `src/generated/prisma` shows up as
  `z.nativeEnum(undefined)` at boot.
- **A new service needs the production `.env` too.** The live stack reads
  `/srv/clawai/.env`, written before the service existed; the deploy never starts
  databases or invents secrets. Declare the service's passwords, URLs and keys in
  `scripts/prod-required-env.manifest`; `scripts/ensure-prod-env.sh` appends what is
  missing and never rewrites a value
  ([skills/add-a-new-service.md](../skills/add-a-new-service.md)).
- **`files.content` is base64 of the uploaded bytes, not extracted text.** The
  readable text is `files.extractedText`
  ([ADR-095](../docs/13-adr/adr-095-attachment-text-extraction-pipeline.md)).
- **LIVE_INTELLIGENCE and HIGHLIGHT_STUDIO are priced by the caller's versioned policy via `fixedCostMicroUsd`,
  not by a routing rate** (auth `FIXED_PRICE_SURFACES`, [rules/37](../rules/37-payg-credit-integrity.md) item 25).
  `HIGHLIGHT_MODELS` is not fixed-price: the user's picks bill per token through chat-service.
- **The highlight worker holds no platform secret (ADR-237):** never add `env_file` or a shared secret to it, and
  never give it a database role other than `claw_highlight_worker`. Anything that needs a key or moves money goes
  through the worker gateway in the API role. A new worker query needs its grant in
  `highlight-worker-grants.constants.ts`; a new worker provider goes into `highlight-worker-pipeline.module.ts`.
  **It is never on `claw-network`:** production puts it on two internal networks only, reaching `live-service`,
  `highlight-db-relay` (to `pg-live`), `highlight-egress` (public web only) and the upload scanner `highlight-clamav`
  (clamd's TCP port only; an uploaded video is scanned there BEFORE ffprobe, ADR-259; a scanner with no verdict means
  retry then refuse, never accept unscanned; ClamAV answers "OK" for a file over its limit unless `AlertExceedsMax yes`, and
  scans at most 2,147,483,645 bytes per stream; a bigger upload is scanned in overlapping windows, ADR-272). A new outbound call from the worker
  goes through `EGRESS_UPSTREAM`; a plain `fetch` works in development and fails in production. Never add anything
  to a `claw-highlight-*` network (`tools/__tests__/highlight-worker-network.test.mjs`). Development is not isolated.
- **Code that reads hostile web content has no route of its own (2026-12-10, both compose stacks):** the scraping
  sidecars reach the internet only through `scraper-egress`, and live-service's yt-dlp runs in `video-downloader`,
  which holds no secret. Run yt-dlp through `runYtdlp`; never add `env_file`, a volume or a network to either box
  (`tools/__tests__/egress-isolation-network.test.mjs`). Since 2026-12-12 (ADR-292) each sidecar has its own internal
  network, research-service's Chromium runs in the `research-browser` container behind the same proxy (never launch a
  browser in research-service), and chat-service pins every administrator-set provider base
  (`fetchDeclaredDestination`; a private runtime must be named in a `*_BASE_URL` variable).
- **Highlight Studio money and limits:** every priced call reserves against the job's approved maximum (a database
  row) before it runs; only the viewed share of an analysis block is settled; the monthly plan limit skips jobs that
  failed because of our error (unknown codes count as ours), the daily limit counts all; automatic YouTube uploads use the
  visibility the user chose, private by default, and only clips that passed every check
  ([ADR-270](../docs/13-adr/adr-270-highlight-retry-style-request-visibility-and-kept-upload.md)). The uploaded file of a
  FAILED, CANCELLED or COMPLETED_PARTIAL job is kept 24 hours for a retry.
- **A Highlight judge or copy pick that cannot answer is replaced, not failed (ADR-255):** only the pick's own failure
  (`pickFault`: provider 429/5xx, unusable reply after the repair) swaps the model, at most twice, in the API-role
  gateway, under request ids `<id>:f1` / `<id>:f2`; a plan refusal, wallet, quota, cap or outage never does. A billed
  job's replacement is never dearer than the model it replaces; a Free job's is the platform's cost inside its budgets
  ([ADR-255](../docs/13-adr/adr-255-a-failed-judge-is-replaced-not-failed.md)).
- **Highlight jobs use the user's daily token allowance (ADR-257):** the counter is auth's quota window, live adds none; a
  billed pick is checked and counted by chat at CHARGE (live adds nothing or it counts twice), a Free pick is held, settled
  and released by live through auth's reserve, finalize and release (one `highlight_token_holds` row per attempt id,
  written before each non-idempotent auth call). An empty window pauses with `TOKENS`, blocks a new job and a resume
  (409 `HIGHLIGHT_DAILY_TOKENS_EXHAUSTED`); thinking counts and is billed as output (ADR-357); the billed picks of one user run one at a
  time under a Redis turn (`highlight:pick-lease:<userId>`, 12 min TTL), so two jobs cannot pass the same last room
  ([ADR-257](../docs/13-adr/adr-257-highlight-jobs-use-the-daily-token-allowance.md)).
- **Highlight speech, caption and moment quality ([ADR-303](../docs/13-adr/adr-303-highlight-quality-speech-moments-research.md)):**
  deploy **file-service first** (its `transcribe-chunk` DTO is strict: an older one answers 400 to `context` and `models`
  and every speech piece fails), and chat before live. The speech hints (`languageHint`, `context`, `models`) are built only
  in live-service's API role; the worker's body carries audio and a clip marker, never a prompt or a model. `speech` and
  `speechClip` are optional policy chains that no seeder or migration writes, so a live-service rollback needs the policy
  rolled back first (same for `candidatesPerClip` and `maxCandidates`). A judge call carries up to **16 images and 4 MiB**:
  live's `HIGHLIGHT_MODEL_MAX_IMAGES` / `HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES` and chat's `INTERNAL_GENERATE_MAX_IMAGES` /
  `INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES` are one contract, changed together. A re-heard clip's pieces are booked under
  stage `TRANSCRIBE` (so the platform model-call ceiling never counts them), key `hl-stt:<job>:clip:<clip>:<piece>:<id>`.
  A caption correction may fix or drop a line, never add one, and a dropped line is never translated.
- **Live & Videos reads every platform but Discord through yt-dlp on the server** (live → shared `SERVER_PULL`,
  recorded → private `RECORDED`, one-click summary → `SUMMARY:<userId>` billed by processed video seconds, never wall
  time); never run yt-dlp on the raw pasted URL or with the `generic` extractor
  ([ADR-221](../docs/13-adr/adr-221-live-intelligence-shared-live-stream-analysis.md) batches 4-6).
- **The dev frontend (Turbopack in Docker on Windows) does not see edits to existing files or new routes until
  restarted** (`docker restart claw-frontend`).
- **Shared packages are consumed through their `dist/`.** A dependent compiled
  against an old `dist` proves nothing; the hooks rebuild stale shared packages
  in dependency order ([rules/34](../rules/34-gate-economy-and-machine-resources.md)).
- **Docker bypasses the host firewall.** Published container ports land in Docker's own iptables chains, so `ufw` /
  `INPUT` rules do not protect them. In production only nginx 80/443 are public: every other port binds to loopback in
  the compose files and is dropped in `DOCKER-USER` by `claw-docker-firewall.service`; fail2ban bans also go into
  `DOCKER-USER` (`chain = DOCKER-USER`), or they would not stop web traffic
  ([rules/68](../rules/68-internal-surfaces-stay-internal.md), incident 2026-11-27).
- **A crawler is proven by its address, never by its User-Agent.** nginx logs `crawler=<claimed> verdict=<none|verified|fake|unchecked>` on
  every request from the operators' published IP ranges (`infra/nginx/verified-crawlers/ranges.conf`, generated); a fake gets 403 and a
  one-day fail2ban ban, a verified crawler is only ever banned for an hour, and Yandex/Baidu (reverse DNS only) are ordinary visitors
  ([ADR-232](../docs/13-adr/adr-232-verified-crawlers-and-edge-rate-limits.md)).
- **Per-address limits do not stop a sign-up farm on rotating residential addresses.** The proof-of-work /
  Turnstile / reCAPTCHA checks, the disposable-email block, the device-fingerprint trial rule and the platform-wide
  velocity limit do ([ADR-222](../docs/13-adr/adr-222-sign-up-abuse-defences-and-internal-surfaces.md)).
- **A data store keeps the password it was created with.** Editing a `*_PASSWORD` in `.env` does not change the
  password inside Postgres, MongoDB, RabbitMQ or Redis; the store then refuses every service. Rotate only with
  `scripts/rotate-db-passwords.sh` (store first, then `.env`, then restart). Every store has its own password; the
  production compose files require each one ([runbook §4](../docs/11-runbooks/runbook-production-host-hardening.md)).
- **Never split context text on `[^a-z0-9]`.** It deletes every non-Latin word: memories, older turns and other chats
  written in Arabic silently never matched. Use `context-tokens.utility.ts` (chat and memory services). And no filter
  stands between a saved memory and the model ([ADR-226](../docs/13-adr/adr-226-every-turn-sees-the-users-whole-context.md)).
- **A local gitleaks older than 8.25.1 reports test fixtures as secrets, and `gitleaks dir .` scans caches.** Older
  binaries ignore the `[[allowlists]]` blocks of `.gitleaks.toml` (CI pins 8.30.1), and a scan of the directory walks
  node_modules and nested worktrees. `npm run security:check` scans only the files git knows and marks an old gitleaks
  SKIPPED, never PASS ([rules/69](../rules/69-security-pass-on-every-change.md)).
- **Every byte a user hands us is scanned before it is used, on every route, not only /files/upload.** Multipart, raw chunks,
  base64 or NDJSON fields, archive entries, bytes fetched from a link and bytes relayed to Drive or a provider need the
  filename, magic-byte, archive-bomb and ClamAV verdict first; an unsure scanner refuses. A new entry point fails
  `tools/__tests__/upload-entry-points-scanned.test.mjs` until it is listed with its scan site; the table is
  [upload-entry-points.md](upload-entry-points.md) ([rules/73](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)).
- **Only file-service may talk to the convert worker.** It runs ffmpeg, qpdf, tesseract and other decoders on users' bytes, so it has no
  secret, no database and no internet, and its network `claw-convert-link` (no token on it) has exactly two members. Its settings live in
  file-service and travel with each job. Deploy it before file-service, and file-service before live-service (strict request bodies)
  ([ADR-317](../docs/13-adr/adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md)).
- **A file is claimed only when it is stored, and its origin never gets lost.** Both services that store files run
  `@claw/shared-output-verify` first; a result carries the strictest origin of its sources (`platform` over `link` over `upload`).
  Sending and deleting need the user's own second request; chat never confirms
  ([ADR-321](../docs/13-adr/adr-321-sending-or-deleting-a-file-needs-the-users-own-confirmation.md)).
- **file-service holds two copies of pdf.js, and both write to one global.** Load them only through `readyPdfReaders`.
- **A tunable number is a registry setting, not a constant or an env var.** auth, payment, routing, chat, threads, thread-generation, file, research, file-generation, live and workspace each host their own
  `tunable_settings` + `tunable_setting_history` tables behind `@claw/shared-settings` (from threads on they use the shared Nest module `@claw/shared-settings-nest`, ADR-300 and ADR-301: one `TunableSettingsModule.register` per service, the actor resolver is required; live-service hosts only platform media, its forgiveness window stays a constant because forgiveness cannot be undone); an admin edits them at
  `/admin/settings/<scope>` with a reason, bounds and an audit row, live within the 60 s cache. The seeder is `ON CONFLICT DO NOTHING`:
  never turn it into an upsert. Never check the whole codebase locally to land one ([rules/76](../rules/76-business-and-operational-numbers-are-registry-settings.md),
  [rules/77](../rules/77-work-lands-in-small-slices.md) item 14, [runbook](../docs/11-runbooks/runbook-registry-settings.md)).
- **Every new chat opens with the progress board, and a new one follows every 2 minutes while work runs** (owner,
  2026-12-30). The `SessionStart` hook
  `.claude/hooks/progress-board.mjs` draws it once when a session opens; nothing checks the 2-minute resend ([rules/79](../rules/79-every-progress-answer-shows-the-board.md) items 9 and 10).
- **"Is it documented?" has one answer:** [the shipped record](../docs/changes/shipped-record.md), generated from git by the release,
  or `npm run record -- --find=<words>` for what is not released yet ([rules/63](../rules/63-docs-move-with-code.md#the-shipped-record)).
- **A progress bar is a step reached, not time left.** `npm run progress:board` reads it from an agent's report or activity log; a report older than
  the board's `since` does not count, and an open part keeps its parent below 100% ([rules/79](../rules/79-every-progress-answer-shows-the-board.md)).
- **In Deep research, "could not be opened" is `pagesAttempted - pagesRead`, never `sourcesFound - pagesRead`** (on 2026-12-30 one job
  found 426 links, tried 100 and was shown as hundreds refused). A search provider's own page text (Exa, Firecrawl, Brave, Ollama) counts as a
  read without spending a page, only where our own fetch would be allowed.
- **A bought Deep research is a budget, held at start and refunded for what it did not spend.** `admit` with `budgetMicroUsd` charges the budget (range from
  `auth.deepResearchBudgetMin/MaxMicroUsd`), freezes the fee (`auth.deepResearchBudgetMarginBps`, 1060) on the `deep_research_admissions` row, and the job may spend `floor(budget * 10000 / (10000 + bps))`.
  CONSUME carries the spend and refunds the rest once, over all its charges, from the kept amount stored when the job ended (`keep_micro_usd`); RELEASE refunds all. Each plan's per-job cap is `Plan.deepResearchMaxCostMicroUsdPerJob`; research-service uses auth's cap and keeps the bounds row as fallback. The cap and the margin are internal: no answer to a user carries either (2026-12-30). A job at its cap still writes its report ([ADR-311](../docs/13-adr/adr-311-a-deep-research-is-bought-with-a-budget-and-stops-at-its-money-cap.md)).
- **The deployer cleans Docker after every deployment; never clean production by hand with a broad prune.** After a deployment that built, once the result is known and any rollback is done, `scripts/deploy-prod.sh` runs `docker image prune -f` (dangling images only), then bounds the BuildKit cache at 10 GB (`--max-used-space`, `--keep-storage` on an old CLI), then logs the disk use and WARNs above 20% (target 10-20% used). Never `system prune`, `image prune -a` or a volume prune: `:claw-rollback` images and database volumes live there. Unused tagged images are left alone on purpose (on-demand `docker run` jobs). [runbook](../docs/11-runbooks/runbook-production-disk-cleanup.md)
- **Backups keep nothing on the server, and a database is backed up because of what it is, not its name.** Every Postgres, MongoDB, Redis and RabbitMQ container is found by image and streamed `zstd` then `age` to Google Drive (no dump file on disk); a running one with no file fails the run. A new dump path must go through `stream_to_remote` and get its restore twin in `claw-restore.sh`. A restore writes only into targets named with `--confirm-overwrite`, and is never tested against a real database ([runbook](../docs/11-runbooks/runbook-backups.md)).
- **The Deep research pause states and the `WALLET` billing value are in the database before anything writes them
  (2026-12-30).** An image from before that release cannot read a row that holds one, so going back further needs the
  [runbook](../docs/11-runbooks/runbook-deep-research-storage-rollback.md). A NULL price policy version means the existing rules.
- **A Deep research job's cap carries spent + held + report reserve** (`committedMicroUsdOf`). Holds are written only for a
  price rule above 1, which no image starts yet; `research_jobs.heldMicroUsd` is not the cost ledger's column of the same name.
- **Deleting a Deep research report never changes what is owed, and its money rows stay (2026-12-30).** The owner's delete and the
  retention sweep empty a `research_jobs` row and keep it, with its charges and the mark `[deleted]` when a report existed: that
  mark decides charge or refund. Only an account deletion removes the rows
  ([guide](../docs/04-backend/service-guide-research.md#update-2026-12-30---the-money-of-a-job-outlives-its-report)).
- **An image runs only the Deep research price rules it lists** (`DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES` in auth,
  `DEEP_IMPLEMENTED_PRICE_POLICIES` in research, 2026-12-30). A job of any other rule is left untouched and never blocks the ones
  behind it. Add a number to both lists only in the release whose code can price it.
- **Under the Deep research rule with an accepted limit, the owner's cancel is charged what was used and is never compensated
  or given back; our own failure gives everything back** (2026-12-30, dark). Past the full-price share the job itself and each option pay their
  full price, delivered or cancelled. Failed calls never count as used (2026-12-31). research-service sends why the job ended and what each part
  did, auth-service computes every amount from terms frozen at the start
  ([guide](../docs/04-backend/service-guide-auth.md#update-2026-12-30---a-wallet-job-from-start-to-refund-dark)).
- **The deployer refuses an image below the price floor, with no override** (2026-12-30). auth, research (API, worker,
  browser) and chat images carry `LABEL claw.deep-research.price-rules`; a deploy or rollback to one without it is refused.
  Adding a price rule means raising the label in the same change; moving a fence file means moving its path in
  `scripts/deploy-prod.sh`. [2.5b](../docs/PRODUCTION_DEPLOYMENT.md#25b-the-price-floor-images-that-may-never-run-again)
- **Deep research is admitted by auth-service, and its dollar is charged at start, never held.** One place decides
  (`internal/deep-research/admit`, `settle`, `allowance/:userId`): administrator, plan, Free guards, the plan's monthly
  count, consent, credit. A job runs up to 24 hours but the credit sweeper reclaims any open hold after 15 minutes, so
  `PaygSurface.DEEP_RESEARCH` reserves and finalizes in one call and a job that delivers nothing is refunded through the
  job-refund path. The memory is one `deep_research_admissions` row per `(userId, requestId)`; only INCLUDED, PAID and
  EXEMPT answers are holds, NEEDS_CONSENT keeps just the quote, and a replay of an ACTIVE or CONSUMED id never holds twice (a RELEASED id is a new attempt)
  ([rules/37](../rules/37-payg-credit-integrity.md) item 25, ADR-307).
- **Video, voice and vendor tools are built but OFF or unproven; none was tried with a real vendor (2026-12-24).** A multi-scene video needs
  three switches on in order: `file.compose.enabled`, `media.video.projectsEnabled`, then `media.video.motionEnabled` for drawn scenes; the public
  page also waits on the frontend constant `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` (false, answers 404). Turning one on does not turn on the others
  ([spec](../docs/02-business-product/video-voice-and-vendor-tools-spec.md), [settings](../docs/06-data/media-tools-settings.md)).
- **A video project charges nothing at Start; each paid step holds and settles its own money.** The ADR-329 and rule 78 wording ("charged at the
  start, unused part given back", a `video-allowance` and a `VIDEO_STUDIO` surface) is not what the code does; the code holds per step
  (`video-shot:<shot id>:<rung>:<remakes>`) through `PaygMeter`. A hold nobody settles is released after 15 minutes and a later settle lands in
  `credit_late_settles`. A settle auth has not confirmed is kept in the service's own table `payg_pending_finalizes` (chat, file, image), so a restart does not lose it (not yet run against a real restart).
- **The media margin (20%, `auth.mediaMarginBps`) is added in auth-service only, and only for pictures, filmed video and music.** Never add it in
  image-service, chat or the frontend. `media.marginPercent` in image-service and the nine `media.vendorTools.*` switches are read by nothing; the real
  vendor tool switches are `chat.vendor*`. `actual_cost_micro_usd` stays the vendor cost.
- **A model with no price row is refused, never free** (voice, music, video, transcription, vendor tools). Sized video prices are keyed
  `<model>@<height>p`; the bare key of Omni 1.2 is its dearest size, the bare key of the Grok models is their 720p price (the size the adapter sends). New rows are routing seed constants (version 22), not a migration.
- **The filmed vendor order (Grok first, Google second; a later vendor only if it costs no more than the quote, else the scene is drawn) is a code constant, not an admin
  list.** The voice chain, by contrast, is four admin slots (`media.speech.voice1Model` to `voice4Model`), and the read-aloud role `TTS_VOICE` is empty by default, which means "use that same chain" (chat-service reads it from
  image-service); a list an admin saved there still decides. OpenAI speech closes 2027-01-06 ([vendor-shutdowns](../docs/11-runbooks/vendor-shutdowns.md)).
- **One render at a time.** The convert worker has 2 CPUs and 2 GB; `file.compose.maxConcurrent` defaults to 1. Real render time and peak memory are
  not measured. Omni vendor job ids live only in memory, so after a restart that scene is remade once.
- **A video project's voice, music, captions and quality check are wired but never run; its pictures step is always skipped, the quality check is
  off (`media.check.enabled`) and the storyboard writer uses the admin planner models.** Read the module's own doc before promising any of them.
- **Vendor web search and code runs are decided in one pure function (`decideVendorTool`)** and only for CHAT and COMPARE; never add a second
  decision place. The hold is the maximum uses times the seeded rate; a missing rate means the tool is not offered.

- **A model the provider retired is redirected by a dated table** (chat-service `model-retirement.constants.ts`, and a
  copy in the coding agent). Ollama's lifecycle page can lag: read `retirement_on` from `/api/show` ([ADR-338](../docs/13-adr/adr-338-a-retired-model-pick-moves-to-its-successor.md)).
- **A spec that fakes a service host must set the matching `*_URL` variable itself.** `assertSafeRequestUrl` allows any host when no `*_URL`
  variable is set (a developer shell) and only the named ones when some are (CI), so such a spec passes locally and fails in CI. Reproduce with
  `OLLAMA_BASE_URL=http://localhost:11434` set (`public-chat-share-owner.spec.ts`).
