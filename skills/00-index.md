# ClawAI — Skills Index

> This folder contains god-mode operational skills for AI agents working on ClawAI. Each skill is a self-contained runbook for a specific task. Use these to execute common operations correctly, quickly, and without asking for clarification.

---

## Available Skills

| Skill                                    | File                                           | When to Use                                                                                                                                                                                                                       |
| ---------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codebase Navigation                      | `01-codebase-navigation.md`                    | Finding files, understanding code flow, tracing a feature end-to-end                                                                                                                                                              |
| New Service Scaffolding                  | `02-service-scaffold.md`                       | Adding the next NestJS service (the monorepo already has 21 + a frontend); the complete every-place list is `add-a-new-service.md`                                                                                                |
| New Feature Scaffolding                  | `03-feature-scaffold.md`                       | Adding a backend + frontend feature within an existing service                                                                                                                                                                    |
| Debug Toolkit                            | `04-debug-toolkit.md`                          | Diagnosing errors, tracing RabbitMQ events, checking Docker logs                                                                                                                                                                  |
| QA Automation Toolkit                    | `05-qa-toolkit.md`                             | Writing and running QA scripts, API fuzzing, DB verification                                                                                                                                                                      |
| Docker Operations                        | `06-docker-toolkit.md`                         | Container management, rebuild procedures, networking                                                                                                                                                                              |
| Local speech container                   | `verify-local-speech-container.md`             | The free `speech` (speaches) STT + TTS container: models, health, LOCAL provider, proof commands                                                                                                                                  |
| Prisma / Database Toolkit                | `07-database-toolkit.md`                       | Migrations, seeding, query patterns, pgvector                                                                                                                                                                                     |
| RabbitMQ Event Bus Toolkit               | `08-event-bus-toolkit.md`                      | Publishing events, consuming events, DLQ inspection                                                                                                                                                                               |
| Refactor Toolkit                         | `09-refactor-toolkit.md`                       | Per-service refactor: dedup, extraction, splits, logging, coverage                                                                                                                                                                |
| Audit Conversational Context             | `audit-conversational-context.md`              | Someone reports the AI forgetting a conversation; regression-gating the context composer against a live deployment                                                                                                                |
| Debug an Attachment a Model Cannot Read  | `debug-an-attachment-the-model-cannot-read.md` | A model replies that it cannot read an attached PDF, image or document. Start from the file row, not the model.                                                                                                                   |
| Add an Archive Format                    | `add-an-archive-format.md`                     | Expand a new archive format or accept a new archive MIME label: signature, MIME maps, chat-service mirror, the tests the 7-Zip (WASM) path needs, and the traps (ADR-114).                                                        |
| Change a Transactional Email             | `change-a-transactional-email.md`              | Reword, add or translate an email the auth service sends, or debug one that arrived in the wrong language or looked broken in a real client.                                                                                      |
| Pick a Model with the Chat Dropdown      | `pick-a-model-with-the-chat-dropdown.md`       | Any screen where a person chooses a model: which component to import, the server check, the test (rules/71)                                                                                                                       |
| Choose the Subagent Model                | `choose-the-subagent-model.md`                 | Before every Agent call: Haiku 5.5 to read, strong model to write or QA, the gate ladder, when to ask the owner                                                                                                                   |
| Verify a Batch Live (API + Playwright)   | `verify-a-batch-live.md`                       | Before calling any batch done: exercise it against the running stack, clear the service worker first, and record the observed outputs.                                                                                            |
| Verify a Release on Production           | `verify-a-release-on-production.md`            | After a release is pushed: CI and Release runs, health, the three kinds of down, read-only host diagnostics, owner-approved changes, prod test rounds, cleanup, report.                                                           |
| Verify Video Generation Live             | `verify-video-generation-live.md`              | Prove video generation on the live stack: rebuilds, the per-clip cost table, one clip per model first, failure signatures (ADR-137).                                                                                              |
| Verify Thread Translations Live          | `verify-thread-translations-live.md`           | Prove the Thread translations on a live stack: rows, failure codes, `?lang` API, page, sitemap and republish (ADR-217).                                                                                                           |
| Run the Live Intelligence QA             | `run-live-intelligence-qa.md`                  | Prove Live Intelligence on a running stack: the five scripts in `scripts/qa/`, prerequisites, the browser-session trick (ADR-221).                                                                                                |
| Add a Media Generation Provider          | `add-a-media-generation-provider.md`           | A new image, video or audio provider or model family: adapter, classifier pattern, family price key, cost seed row, tool table, picker, docs (ADR-213, 214, 215)                                                                  |
| Add a Localized Money Surface            | `add-a-localized-money-surface.md`             | Show an amount in the visitor's currency: the two calls that do it, the difference between a price and a charge, and the shortcuts that quietly break it.                                                                         |
| Add a Fetch Strategy                     | `add-a-fetch-strategy.md`                      | Register a new web-fetch escalation strategy (TLS-impersonating client, reader proxy, archive fallback) into research-service's pluggable fetch-strategy layer (ADR-121).                                                         |
| Add a Platform Adapter                   | `add-a-platform-adapter.md`                    | Chat should read one more platform's public post or page: strict match, allow-listed host, scan, block reasons, fixtures, live probe (ADR-275)                                                                                    |
| Add a Source to the Research Catalogue   | `add-a-source-to-the-research-catalog.md`      | Deep research should know one more public site or country: seed line format, admin add and probe, probe JSONL import, a new protocol reader                                                                                       |
| Commit and Push Each Change              | `commit-and-push-each-change.md`               | Landing work: one gated commit, pushed before the next one starts                                                                                                                                                                 |
| Reconcile Billing State                  | `reconcile-billing-state.md`                   | Diagnose, run, and verify owner-safe billing reconciliation                                                                                                                                                                       |
| Debug a Stuck Scheduled Job              | `debug-a-stuck-scheduled-job.md`               | Recover locked, crashed, or incomplete bounded scheduled work                                                                                                                                                                     |
| Add a Payment Gateway Flow               | `add-a-payment-gateway-flow.md`                | Add verified, idempotent, redacted provider payment behavior                                                                                                                                                                      |
| Deadlock Recovery                        | `deadlock-recovery.md`                         | Reasoning stuck (rabbit hole) or activity looping with no progress (deadlock/livelock)                                                                                                                                            |
| Reasoning Balance                        | `reasoning-balance.md`                         | Deciding whether to keep investigating or start executing (over- vs under-thinking)                                                                                                                                               |
| Blocker Validation                       | `blocker-validation.md`                        | Before declaring "Blocked:" — checklist for a real blocker vs. an excuse to stop                                                                                                                                                  |
| Keep an Agent Honest                     | `keep-an-agent-honest.md`                      | Applying AI-Psychiatry discipline (locked DoD, evidence not assumption, no hidden recursion, one control at a time) when the plugin isn't installed                                                                               |
| Add an App Route (page)                  | `add-app-route.md`                             | Adding a new navigable screen to the portal that needs a URL, sidebar entry, and route constant.                                                                                                                                  |
| Publish a Public Marketing Page          | `publish-a-public-marketing-page.md`           | Adding an indexable page under `(marketing)`: registry entry, 13-locale SEO copy, Lighthouse URL, internal links, coverage tests.                                                                                                 |
| Change the Product Positioning           | `change-the-product-positioning.md`            | The slogan, description, pillars or flagship list changes: the one canonical home, the code audit behind every claim, and the fan-out to README, wiki, routers and bootstrap (ADR-126).                                           |
| Verify a Responsive Layout in a Browser  | `verify-responsive-layout-in-browser.md`       | A layout, header, shell or growing input changed: the size matrix, the zoom row, the content states, and the evidence a redesign has to produce.                                                                                  |
| Measure the Chat Network Baseline        | `measure-chat-network-baseline.md`             | Before/after numbers for any change claiming less traffic, polling, payload or telemetry: two thread states, decoded vs transfer size, printed cadences.                                                                          |
| Add a Config Value                       | `add-config-value.md`                          | A new secret, credential reference, URL, port or other bootstrap value is needed by a service (a tunable number is a registry setting instead).                                                                                   |
| Convert a Constant to a Setting          | `convert-a-constant-to-a-setting.md`           | A hard-coded limit, cap, threshold, timeout, retry count or retention period must become an admin-editable registry setting: the eight steps, the order, the two duplicated $0.15 ceilings (rule 76).                             |
| Add an Event Consumer                    | `add-event-consumer.md`                        | A service must react to another service's event (audit logging, cache invalidation, downstream sync).                                                                                                                             |
| Add a Library Adapter / Wrapper          | `add-library-adapter.md`                       | Introducing a new npm package (HTTP SDK, PDF renderer, diffusion client, etc.) into a service.                                                                                                                                    |
| Add a Migration                          | `add-migration.md`                             | Any `schema.prisma` change (new model, column, index, relation, enum value).                                                                                                                                                      |
| Add a Permission                         | `add-permission.md`                            | A new endpoint or action needs its own authorization gate distinct from existing permissions.                                                                                                                                     |
| Meter a Paid Provider Call               | `meter-a-paid-provider-call.md`                | Adding ANY new code path that calls a paid cloud model. Reserve/finalize/release, the requestId, the PaygSurface, the 402.                                                                                                        |
| Deploy PAYG Credit                       | `deploy-payg-credit.md`                        | Shipping or rolling back the connector-credit wallet. Boot order, seed verification, kill switch.                                                                                                                                 |
| Add a Prisma Model                       | `add-prisma-model.md`                          | A new persisted entity is needed inside a service's bounded context.                                                                                                                                                              |
| Add an AI Provider Connector             | `add-provider-connector.md`                    | Onboarding a new upstream AI provider with its own auth, model list, and health semantics.                                                                                                                                        |
| Expose Models For Local Testing          | `expose-models-for-local-testing.md`           | Grok / Claude / any connector model returns MODEL_NOT_EXPOSED, or "use grok" silently falls back, on the LOCAL dev stack (never prod seeds).                                                                                      |
| Add an OpenAI-compatible Provider        | `add-an-openai-compatible-provider.md`         | A new provider whose API is OpenAI-shaped (Groq, OpenRouter, Cerebras, etc.) — one `CONNECTOR_PRESETS` entry, no new adapter class (ADR-117).                                                                                     |
| Add a RabbitMQ Event                     | `add-rabbitmq-event.md`                        | A domain state change should notify other services (created/updated/deleted, completed, health-checked, synced, etc.).                                                                                                            |
| Add a Workspace Connector                | `add-workspace-connector.md`                   | Onboarding a new SaaS/productivity provider that needs OAuth, webhook ingestion, and background sync.                                                                                                                             |
| backend-architecture-review.md           | `backend-architecture-review.md`               | See the runbook.                                                                                                                                                                                                                  |
| Skill — communicate briefly              | `communicate-briefly.md`                       | See the runbook.                                                                                                                                                                                                                  |
| Create a Backend Feature Module          | `create-backend-module.md`                     | Adding a new domain concept (e.g. `templates`, `webhooks`) to a service that already owns the data. - Grouping related endpoints + events + persi…                                                                                |
| Create a Client Container                | `create-client-container.md`                   | A page/section needs interactivity (`'use client'`) and must connect a controller hook to a presentational subtree.                                                                                                               |
| Create a Controller                      | `create-controller.md`                         | Exposing a new endpoint on an existing or new module.                                                                                                                                                                             |
| Create a DTO                             | `create-dto.md`                                | Adding or changing a request body, query, or event payload shape.                                                                                                                                                                 |
| Create a Frontend Module (feature slice) | `create-frontend-module.md`                    | Adding a brand-new user-facing area (list + detail + create/edit) that spans a page, hooks, repository, and i18n.                                                                                                                 |
| Create a Manager / Use Case              | `create-manager-or-use-case.md`                | Chaining multiple external calls (LLM providers, connector adapters) with retries or fallback.                                                                                                                                    |
| Create a New Microservice                | `create-microservice.md`                       | A genuinely new bounded context is needed that no existing service owns (new DB, new domain, new port after 4017).                                                                                                                |
| Create a Presentational Component        | `create-presentational-component.md`           | Adding a card, row, badge, list item, form field, or any pure-render piece driven by props.                                                                                                                                       |
| Create a Query Hook (useQuery)           | `create-query.md`                              | Reading a list or a single entity from the backend (`/api/v1/...` via nginx).                                                                                                                                                     |
| Create a Repository                      | `create-repository.md`                         | Adding persistence for a new model or a new query on an existing model.                                                                                                                                                           |
| Create a Service                         | `create-service.md`                            | Implementing the behaviour behind a controller endpoint.                                                                                                                                                                          |
| Create a View-Model (Controller) Hook    | `create-view-model-hook.md`                    | A page/container needs data + handlers wired together behind one `use<Domain>Page()` call.                                                                                                                                        |
| debug-flaky-test.md                      | `debug-flaky-test.md`                          | A test fails intermittently in CI or locally without a code change.                                                                                                                                                               |
| does the shape exist at all?             | `execute-prompt-pack.md`                       | Whenever work arrives as a document rather than a one-line request: a prompt pack, an execution prompt, a plan pack, an implementation brief.                                                                                     |
| frontend-architecture-review.md          | `frontend-architecture-review.md`              | See the runbook.                                                                                                                                                                                                                  |
| increase-coverage-correctly.md           | `increase-coverage-correctly.md`               | A workspace's coverage is below the target in [`../testing/coverage-policy.md`](../testing/coverage-policy.md), or your change dropped it.                                                                                        |
| Reuse Before Creating                    | `reuse-before-creating.md`                     | You are about to write a utility, type, constant, enum, guard, or adapter.                                                                                                                                                        |
| Add Pagination to a List                 | `add-pagination-to-a-list.md`                  | A table can grow past one screen, or someone is "pressing Next forever". One shared control; do not hand-roll a ninth.                                                                                                            |
| Give a Surface the Same Context as Chat  | `give-a-surface-the-same-context-as-chat.md`   | You are adding or fixing anything that asks a model a question and it needs history, files, memory, cross-thread context or research.                                                                                             |
| Debug a Video the Model Cannot Read      | `debug-a-video-the-model-cannot-read.md`       | A video sits in "processing", has no transcript, or the model answers as if nothing was attached. ffmpeg, probe, plan limit, transcription reason, frames.                                                                        |
| Verify Multimodal Routing Live           | `verify-multimodal-routing-live.md`            | Prove image/voice/video/TTS/image-generation routing on a running stack: `qa/test-multimodal.sh` (free vs paid) + the live per-model capability matrix; deploy order and NOT-RUN list.                                            |
| Add a Voice Note or Transcription Path   | `add-a-voice-note-or-transcription-path.md`    | Audio is uploaded and something must read it, or a connector gains speech-to-text.                                                                                                                                                |
| Add an Outbound HTTP Destination         | `add-an-outbound-http-destination.md`          | A call fails with "refusing a host this service does not call", or a service must reach a host it has never reached before.                                                                                                       |
| security-review.md                       | `security-review.md`                           | See the runbook.                                                                                                                                                                                                                  |
| write-api-contract-tests.md              | `write-api-contract-tests.md`                  | When a DTO/schema is consumed by more than one place (another service via HTTP, the frontend, or a shared package) and you need to prove a change t…                                                                              |
| write-backend-e2e-tests.md               | `write-backend-e2e-tests.md`                   | For any endpoint whose correctness depends on the full request pipeline — guards, interceptors, validation pipes, the exception filter — not just t…                                                                              |
| Write Integration Tests                  | `write-integration-tests.md`                   | A feature spans multiple modules or multiple services (e.g.                                                                                                                                                                       |
| Write Service-Layer Tests                | `write-service-tests.md`                       | New/changed `*.service.ts` or `*.manager.ts` method.                                                                                                                                                                              |
| Write Unit Tests                         | `write-unit-tests.md`                          | New/changed utility in `src/common/utilities/` or `packages/shared-utilities/`.                                                                                                                                                   |
| Add a Search Provider From a Template    | `add-a-search-provider-from-a-template.md`     | The admin path: template, vendor key, duplicate, archive, out-of-credit.                                                                                                                                                          |
| Probe a Platform                         | `probe-a-platform.md`                          | A site must be tested before it is a research source: the polite probe, its verdicts (READ_LIVE ... BLOCKED, DEAD), M1-M5, resume, what a report may hold (Deep research catalogue)                                               |
| Add a Board Search Language              | `add-a-board-search-language.md`               | Tuning Threads Board search (normaliser, text-search config, trigram) for a new or weak locale.                                                                                                                                   |
| Investigate a Production Intrusion       | `investigate-a-production-intrusion.md`        | Odd users, traffic or data in production: SSH logins vs GitHub ranges, outside-in port probe, Redis/Postgres traces, nginx probes and backdoor header test, sign-up farm queries, then reversible containment (rules/68, ADR-222) |
| Secure Every Change                      | `secure-every-change.md`                       | Every change, no command: `npm run security:check`, attack-surface research, abuse tests first, a penetration-style trial, stress and performance numbers, patch the root cause, no scanner left red (rule 69)                    |
| Never Push a Red GitHub Check            | `never-push-a-red-github-check.md`             | Every push: gates:receipt with ci:parity before it, `npm run ci:watch` after it until every check is green, a red check fixed at the root and pushed again (rules/23, 77)                                                         |
| Add an Upload Path                       | `add-an-upload-path.md`                        | A new upload, import, recorder, drive action or link source: scan before the first read, nginx cap in both files, guard entry, abuse tests (rule 73)                                                                              |
| Add a Search Provider                    | `add-a-search-provider.md`                     | A new web-search vendor or API: a custom (GENERIC_HTTP) provider is a row with a mapping, no code; what the mapping may hold, the safety it gets for free, how to test it, and when a coded adapter is still needed               |
| Upgrade or Merge a Dependency PR         | `upgrade-or-merge-a-dependency-pr.md`          | Any Dependabot PR, alert or version bump: batch them all, only upward, one rebuilt lockfile checked for drops and stale entries, SHA-pinned actions, major review, every workspace and a scanned image (rule 70)                  |
| Grow the Knowledge Layer                 | `grow-the-knowledge-layer.md`                  | Every change: work out which rules/skills/docs/.ai files must move with the code (rule 33)                                                                                                                                        |
| Run the Gates Once and Land              | `run-gates-once-and-land.md`                   | Proving a change green once, landing it, and giving the machine back (rule 34)                                                                                                                                                    |
| Pair and Use a Mobile Device Token       | `pair-and-use-a-mobile-device-token.md`        | Changing or verifying the F097 mobile device token class: pairing, the ten phone routes, default-deny proof, curl live recipe                                                                                                     |
| Lint and Test Only What Changed          | `lint-and-test-only-what-changed.md`           | The exact commands before a commit: lint the changed FILES, test the touched workspace once (rule 48)                                                                                                                             |
| Add a Shared Package to a Service        | `add-a-shared-package-to-a-service.md`         | Declare `@claw/shared-*` AND build it in both Dockerfiles; the stale-host-dist `ERR_MODULE_NOT_FOUND` crash it prevents (rule 14 §6)                                                                                              |
| Finish Worktree/Branch with a PR         | `finish-worktree-branch-with-pr.md`            | The agent created a dedicated worktree + branch for a task; the task ends with a PR and release notes, not just pushed commits (rule 39)                                                                                          |
| Run the Deep research end-to-end lane    | `run-the-deep-research-e2e-lane.md`            | Test Deep research on this PC with no spend and no internet: fixture sites, fake vendors and model, seeded users per plan, the plan matrix, the load check, the production-build browser lane.                                    |
| Run the Whole QA Team                    | `run-the-qa-team.md`                           | Before saying done on ANY change: every QA hat, the API/RBAC/browser/responsive lanes, and the evidence each one produces (rule 49)                                                                                               |
| Run the Threads Generation Queue         | `run-threads-generation-queue.md`              | Deploying or diagnosing durable Threads generation jobs, checkpoints, cancellation, and budget closure                                                                                                                            |
| Add a New Service (every place)          | `add-a-new-service.md`                         | A new `apps/claw-<name>-service` is created: compose x4 + overlays, nginx x2, TLS hosts, installers, production `.env` manifest, health, CI/coverage, permissions, docs, wiki, memory, with a verify command per item             |
| Add a Catalog Plugin                     | `add-a-catalog-plugin.md`                      | You add or change a first-party or curated plugin in the plugin catalog: the manifest, its 13 translations, the adapter key, the seeder and the tests that must stay green                                                        |
| Register an MCP Server Safely            | `register-an-mcp-server-safely.md`             | You touch where the plugin service connects (user MCP server, fetching adapter, egress guard, invoke path): the five rules, the hostile-case workflow, the live proofs and the traps (ADR-179)                                    |
| Debug a Failed Thread Generation         | `debug-a-failed-thread-generation.md`          | A Thread generation failed or stalled: read the owner step log, distinguish author preference from a real Judge/Critic gate, and resume checkpointed work                                                                         |
| Add a Product Tour                       | `add-a-product-tour.md`                        | Adding or changing a guided tour, its `data-tour` targets or its 13-locale copy                                                                                                                                                   |
| Verify the Research Loop Live            | `verify-the-research-loop-live.md`             | After touching the planner, crawl or narration: prove SSE and stored milestones, page-tick behavior, GitHub repository bounds, and refresh persistence (rules 41, 50)                                                             |
| Run the Coding-Agent Release Rounds      | `run-coding-agent-release-rounds.md`           | After every coding-agent release: repair the baked shared-package drift, find the tool-capable connector models, run the live rounds, and triage what fails (rule 53)                                                             |
| Read Production Logs                     | `read-production-logs.md`                      | Every container (services, nginx, DBs) ships to `server_logs` via the read-only Vector shipper; query with filters, debug a silent shipper, never mount the Docker socket (ADR-101)                                               |
| Watch Production Health                  | `watch-production-health.md`                   | Is it up, what went down, for how long: the /observability status section, its admin API, and how to change it without leaking a host or adding a fan-out (ADR-113, plan B3)                                                      |
| Add a Service Metric                     | `add-a-service-metric.md`                      | A counter/histogram a health check cannot see: bounded labels (enum values, `other`), `MetricsRegistry`, `/api/v1/metrics` internal only, scrape job + test (ADR-113 addendum)                                                    |
| Add a Grafana Dashboard                  | `add-a-grafana-dashboard.md`                   | Dashboards are code under `infra/grafana/dashboards/`; the UI cannot save one; stable uid, correct datasource uid, recreate not restart, try-it-live sandbox (ADR-115)                                                            |
| Apply Akinator Without the Plugin        | `apply-akinator-without-the-plugin.md`         | Any repo-changing task when the `akinator` plugin isn't installed: the 12 stations in order and the ClawAI path each artifact lands in (rule 55)                                                                                  |
| Akinator (in-app skill)                  | `akinator/SKILL.md`                            | Runs on EVERY repository change with no command (rule 65): the 12 stations, their references and the read-only tools under `skills/akinator/scripts` (ADR-207)                                                                    |
| Ship a Feature Marketing Page            | `ship-a-feature-marketing-page.md`             | A new flagship, core or big feature or product introduction: route, registries, footer, sitemap, llms.txt, video, screenshots, 13 locales, RTL, Lighthouse, QA checklist (rule 66)                                                |
| Add an Answer Export Format              | `add-an-answer-export-format.md`               | A new "Download as" format on chat answers: browser vs server build, Prisma enum + migration, converter magic-byte spec, 13 locales, live download proof (ADR-105)                                                                |
| Debug a Random Sign-Out                  | `debug-a-sign-out.md`                          | Users logged out with two tabs, after sleep, or in VS Code: reproduce with the session probe + two Playwright tabs, read the grace log, know which defence covers which race (ADR-106)                                            |
| Run the File-Model Matrix                | `run-the-file-model-matrix.md`                 | Which models write which formats: every model × format × N real files through chat → writer → render → download, checked per format; restores FILE_WRITER; resumable (F4)                                                         |
| Add a Helper Model Role                  | `add-a-helper-model-role.md`                   | A model beside the chosen one (gate, file writer, vision helper): role + migration + seed, candidates client, per-turn metering, admin tab (rule 51 §7)                                                                           |
| Add an Admin Usage Dimension             | `add-an-admin-usage-dimension.md`              | You add a figure to the admin per-user usage modal or the Observability "Platform usage" section: where each dimension is stored, what is missing, the bounded-query rules                                                        |
| Propagate a Chat Change to Every Mode    | `propagate-a-chat-change-to-every-mode.md`     | Change normal chat behavior: walk all ten surfaces and verify unavailable Judge results never display as approved                                                                                                                 |
| Fix a Corrupted Page Layout              | `fix-a-corrupted-page-layout.md`               | A portal page shows a blank band, endless scroll or a pushed-off top bar: find the escaped absolute element and fix it at the owner                                                                                               |

---

## Key Reference Docs

These `docs/` pages answer the questions skills most often depend on:

| Question                                                         | Doc                                                                                             |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| How does the build/compile work? (tsgo, tsc-alias, tsconfig, CI) | [docs/08-runtime-devops/build-system.md](../docs/08-runtime-devops/build-system.md)             |
| What port / database does service X use?                         | [docs/08-runtime-devops/port-service-map.md](../docs/08-runtime-devops/port-service-map.md)     |
| How does a request flow across services?                         | [docs/03-architecture/end-to-end-data-flow.md](../docs/03-architecture/end-to-end-data-flow.md) |
| Something is broken — which runbook?                             | [docs/11-runbooks/README.md](../docs/11-runbooks/README.md)                                     |
| Every event producer/consumer                                    | [docs/03-architecture/event-bus.md](../docs/03-architecture/event-bus.md)                       |
| Per-service deep dive                                            | [docs/04-backend/service-guide-<name>.md](../docs/04-backend/)                                  |
| All env vars                                                     | [docs/06-data/environment-variables.md](../docs/06-data/environment-variables.md)               |

> **Build reminder:** the repo compiles with **TypeScript 7** (the `typescript7`
> alias, run through `tools/typescript/run-ts7.mjs`) + `tsc-alias`, NOT
> `nest build`. `npm run build/typecheck/dev` already wrap it per workspace. Docker images are `node:26-bookworm-slim` (glibc).

---

## How to Use This Folder

1. Identify the type of task you are about to perform
2. Open the relevant skill file
3. Follow the runbook step-by-step
4. If the skill file does not cover your case, check `rules/` for constraints first

---

## Skill Update Rule

When you discover a new technique, shortcut, or pattern that isn't documented here, add it to the relevant skill file immediately. Skills rot when they go stale — keep them current.

---

## Quick-Reference Card

### Find anything in the codebase

```bash
# Find a file
find apps/ -name "*.ts" | xargs grep -l "keyword"

# Find a function
grep -r "functionName" apps/ --include="*.ts" -l

# Find all usages of an enum value
grep -r "ModelLifecycle.ACTIVE" apps/ --include="*.ts"

# Find all endpoints
grep -r "@Get\|@Post\|@Put\|@Patch\|@Delete" apps/ --include="*.controller.ts" -l
```

### Land a change (the hooks run the quality suite)

```bash
# The hooks gate the change for its type (rules/23-git-commits-hooks-and-release-gates.md, gate matrix)
git add <explicit paths>
git commit -m "<type>(<scope>): <subject>" -m "Docs: updated <what>"
git push origin <branch>
```

### Check a service is healthy

```bash
curl -s http://localhost:4003/health | jq .
./scripts/claw.sh ps connector-service
```

### Get auth token for API testing

```bash
TOKEN=$(curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@claw.ai","password":"Admin123!"}' | jq -r '.accessToken')
echo $TOKEN
```

### Tail service logs

```bash
./scripts/claw.sh logs -f chat-service
./scripts/claw.sh logs connector-service --tail=50
```

## Generated artifacts are a hard gate

`.ai/**`, every workspace `AGENTS.md`, the per-model routers and the inventory
snapshot are generated; the pre-commit hook regenerates and stages them, and CI
fails on a stale one. The rule, the fix for a red CI and the ordering trap live in
one place: [rules/24](../rules/24-generated-files-and-knowledge-freshness.md#generated-artifacts-are-a-hard-gate-never-optional).
