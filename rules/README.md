# ClawAI Rules Catalog

This directory is the authoritative constraint catalog for every contribution to
the ClawAI monorepo — human or AI. It is part of the AI-native engineering
operating system: rules here are written to be read by agents (Claude, Codex,
Cursor, any other) as well as people, and most are backed by an automated
enforcement mechanism so that "the rule" and "the check" never drift apart.

Do not skim. Read [`00-non-negotiable-rules.md`](00-non-negotiable-rules.md)
before touching any code, then the numbered file(s) for your task domain.

## Authority hierarchy (higher wins on conflict)

When two documents disagree, the higher tier is correct and the lower one is a
bug to be fixed. Resolve up, never down.

1. **`CLAUDE.md`** (repo root) — the master project reference and agent operating manual.
2. **`rules/00-non-negotiable-rules.md`** — the hard blockers.
3. **`context/architecture-map.md`** — the canonical service/route/event map.
4. **`context/stack-and-toolchain.md`** — the canonical toolchain contract.
5. **Numbered `rules/*.md`** (this catalog, `01`–`40`).
6. **`skills/*.md`** — operational runbooks (how-to; rules are the what/why).
7. **`context/*` + `memory/*`** — supporting context and durable agent memory.
8. **`.ai/` manifests** (`.ai/manifests/*.json`, `.ai/BOOTSTRAP.md`, `.ai/packs/*.md`) — machine-readable derived facts.
9. **Compact AI routers** (`CODEX.md`, `cursor.md` and other per-tool entrypoints) — mirrors, never originals.

> The legacy `rules/00-master-rules.md … 09-refactor-rules.md` set remains valid
> and is not superseded; this numbered `00-40` catalog is the finer-grained,
> enforcement-tagged expansion that lives alongside it. The full one-line index
> of every numbered file lives in [`00-master-rules.md`](00-master-rules.md).

### Money and entitlement rules

Two rules govern the paths that move money, and they compose rather than overlap:

| Rule                                                                                     | Governs                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [`28-billing-integrity-and-api-contracts.md`](28-billing-integrity-and-api-contracts.md) | Charging for something already delivered: prices, invoices, refunds, subscription entitlement, quota windows                    |
| [`37-payg-credit-integrity.md`](37-payg-credit-integrity.md)                             | Spending a customer's money **before** they see a result: PAYG reservation, the affordability clamp, the credit ledger, top-ups |

### Verification and QA rules

Two rules govern proving a change works, and they compose rather than overlap:

| Rule                                                                                       | Governs                                                                                                                            |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| [`44-live-verification-before-done.md`](44-live-verification-before-done.md)               | Whether the change was seen running at all: the API lane, the browser lane, the stale-container traps, and the service image start |
| [`49-qa-team-discipline-and-test-evidence.md`](49-qa-team-discipline-and-test-evidence.md) | **Who you must be** while verifying and what you must produce: every QA hat, the device matrix, and evidence for every claim       |

### Abuse limits on public auth routes

| Rule                                                           | Governs                                                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`58-auth-route-rate-limits.md`](58-auth-route-rate-limits.md) | Per-route budgets on sign-in / sign-up (auth-service + agent-service), hashed keys, fail-open, nginx zone |

## Rules not listed in the tables of this page

| Rule                                                                                                               | Title                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [`01-planning-rules.md`](01-planning-rules.md)                                                                     | ClawAI — Planning Rules (Phase 0 + 0g)                                                |
| [`01-task-intake-and-planning.md`](01-task-intake-and-planning.md)                                                 | 01 — Task Intake and Planning                                                         |
| [`02-backend-rules.md`](02-backend-rules.md)                                                                       | ClawAI — Backend Architecture Rules                                                   |
| [`02-monorepo-and-workspace-ownership.md`](02-monorepo-and-workspace-ownership.md)                                 | 02 — Monorepo and Workspace Ownership                                                 |
| [`03-frontend-rules.md`](03-frontend-rules.md)                                                                     | ClawAI — Frontend Architecture Rules                                                  |
| [`03-microservice-boundaries.md`](03-microservice-boundaries.md)                                                   | 03 — Microservice Boundaries                                                          |
| [`04-nextjs-app-router.md`](04-nextjs-app-router.md)                                                               | 04 — Next.js App Router                                                               |
| [`04-testing-rules.md`](04-testing-rules.md)                                                                       | ClawAI — Testing Rules (Mandatory)                                                    |
| [`05-frontend-components-and-hooks.md`](05-frontend-components-and-hooks.md)                                       | 05 — Frontend Components and Hooks                                                    |
| [`05-infra-rules.md`](05-infra-rules.md)                                                                           | ClawAI — Infrastructure Rules                                                         |
| [`06-docs-rules.md`](06-docs-rules.md)                                                                             | ClawAI — Documentation Rules                                                          |
| [`06-frontend-queries-and-cache.md`](06-frontend-queries-and-cache.md)                                             | 06 — Frontend Queries and Cache                                                       |
| [`07-backend-controllers-and-transport.md`](07-backend-controllers-and-transport.md)                               | 07 — Backend Controllers and Transport                                                |
| [`07-commit-rules.md`](07-commit-rules.md)                                                                         | ClawAI — Commit and PR Rules                                                          |
| [`08-backend-managers-and-use-cases.md`](08-backend-managers-and-use-cases.md)                                     | 08 — Backend Managers and Use Cases                                                   |
| [`08-security-rules.md`](08-security-rules.md)                                                                     | ClawAI — Security Rules                                                               |
| [`09-backend-services.md`](09-backend-services.md)                                                                 | 09 — Backend Services                                                                 |
| [`09-refactor-rules.md`](09-refactor-rules.md)                                                                     | ClawAI — Refactor Rules (Mandatory)                                                   |
| [`10-repositories-and-persistence.md`](10-repositories-and-persistence.md)                                         | 10 — Repositories and Persistence                                                     |
| [`11-dtos-and-validation.md`](11-dtos-and-validation.md)                                                           | 11 — DTOs and Validation                                                              |
| [`12-types-enums-constants-and-declaration-ownership.md`](12-types-enums-constants-and-declaration-ownership.md)   | 12 — Types, Enums, Constants, and Declaration Ownership                               |
| [`13-external-library-wrappers-and-adapters.md`](13-external-library-wrappers-and-adapters.md)                     | 13 — External Library Wrappers and Adapters                                           |
| [`14-shared-packages.md`](14-shared-packages.md)                                                                   | 14 — Shared Packages                                                                  |
| [`15-configuration-and-environment.md`](15-configuration-and-environment.md)                                       | 15 — Configuration and Environment                                                    |
| [`16-authentication-and-authorization.md`](16-authentication-and-authorization.md)                                 | 16 — Authentication and Authorization                                                 |
| [`17-rabbitmq-events-and-jobs.md`](17-rabbitmq-events-and-jobs.md)                                                 | 17 — RabbitMQ Events and Jobs                                                         |
| [`18-error-handling-and-reliability.md`](18-error-handling-and-reliability.md)                                     | 18 — Error Handling and Reliability                                                   |
| [`19-logging-observability-and-redaction.md`](19-logging-observability-and-redaction.md)                           | 19 — Logging, Observability, and Redaction                                            |
| [`20-i18n-and-user-facing-messages.md`](20-i18n-and-user-facing-messages.md)                                       | 20 — i18n and User-Facing Messages                                                    |
| [`21-security-and-secrets.md`](21-security-and-secrets.md)                                                         | 21 — Security and Secrets                                                             |
| [`22-testing-and-coverage.md`](22-testing-and-coverage.md)                                                         | 22 — Testing and Coverage                                                             |
| [`23-git-commits-hooks-and-release-gates.md`](23-git-commits-hooks-and-release-gates.md)                           | 23 — Git Commits, Hooks, and Release Gates                                            |
| [`24-generated-files-and-knowledge-freshness.md`](24-generated-files-and-knowledge-freshness.md)                   | 24 — Generated Files and Knowledge Freshness                                          |
| [`26-prompt-pack-intake-protocol.md`](26-prompt-pack-intake-protocol.md)                                           | Rule 26 — Prompt-pack and execution-prompt intake protocol                            |
| [`27-engineering-mindsets.md`](27-engineering-mindsets.md)                                                         | Rule 27 — The ClawAI engineering mindsets                                             |
| [`29-communication-style.md`](29-communication-style.md)                                                           | 29 — Communication style (MANDATORY)                                                  |
| [`30-agent-self-regulation-and-loop-prevention.md`](30-agent-self-regulation-and-loop-prevention.md)               | 30 — Agent Self-Regulation and Loop Prevention                                        |
| [`31-anti-gaming-and-semantic-compliance.md`](31-anti-gaming-and-semantic-compliance.md)                           | 31 — Anti-Gaming and Semantic Compliance                                              |
| [`32-underthinking-and-reasoning-balance.md`](32-underthinking-and-reasoning-balance.md)                           | 32 — Underthinking and Reasoning Balance                                              |
| [`33-knowledge-compounding-and-context-velocity.md`](33-knowledge-compounding-and-context-velocity.md)             | 33 — Knowledge Compounding and Context Velocity                                       |
| [`34-gate-economy-and-machine-resources.md`](34-gate-economy-and-machine-resources.md)                             | 34 — Gate Economy and Machine Resource Discipline                                     |
| [`35-super-administrator-and-privilege-boundaries.md`](35-super-administrator-and-privilege-boundaries.md)         | 35 — The Super Administrator and Privilege Boundaries                                 |
| [`36-floating-ui-and-toast-clearance.md`](36-floating-ui-and-toast-clearance.md)                                   | 36 — Floating UI and Toast Clearance                                                  |
| [`38-adsense-eligibility-and-low-value-content.md`](38-adsense-eligibility-and-low-value-content.md)               | 38 — AdSense Eligibility and Low-Value-Content Policy                                 |
| [`39-worktree-branch-completion-pr-and-release-notes.md`](39-worktree-branch-completion-pr-and-release-notes.md)   | 39 — Worktree/Branch Completion: PR and Release Notes                                 |
| [`40-chat-surface-layout-and-composer.md`](40-chat-surface-layout-and-composer.md)                                 | 40 — Chat Surface Layout and the Composer                                             |
| [`41-web-evidence-truthfulness.md`](41-web-evidence-truthfulness.md)                                               | 41 — Web Evidence Truthfulness                                                        |
| [`42-attachment-understanding.md`](42-attachment-understanding.md)                                                 | 42 — Attachment Understanding                                                         |
| [`43-account-state-disclosure-and-transactional-email.md`](43-account-state-disclosure-and-transactional-email.md) | Rule 43 — Account-state disclosure, and transactional email                           |
| [`45-display-currency-versus-settlement-currency.md`](45-display-currency-versus-settlement-currency.md)           | 45 — Display currency is never settlement currency                                    |
| [`46-token-quota-enforcement-and-window-integrity.md`](46-token-quota-enforcement-and-window-integrity.md)         | 46 — Token quota enforcement and window integrity                                     |
| [`47-client-bundle-weight-and-barrel-boundaries.md`](47-client-bundle-weight-and-barrel-boundaries.md)             | 47 — Client bundle weight and barrel boundaries                                       |
| [`48-lint-and-test-only-what-changed.md`](48-lint-and-test-only-what-changed.md)                                   | 48 — Parallel slices, the VERY STRICT testing workflow and scoped checks              |
| [`50-agentic-research-loop-and-narration.md`](50-agentic-research-loop-and-narration.md)                           | Rule 50 — The research loop: plan first, open what the user named, narrate everything |
| [`51-router-candidates-and-model-window-fit.md`](51-router-candidates-and-model-window-fit.md)                     | Rule 51 — Router candidates come from admin exposure; every prompt fits its model     |
| [`52-every-schema-ships-a-migration.md`](52-every-schema-ships-a-migration.md)                                     | Rule 52 — Every Prisma schema ships its migrations                                    |
| [`53-coding-agent-release-rounds.md`](53-coding-agent-release-rounds.md)                                           | 53 — Every coding-agent release is proven by live rounds                              |
| [`54-evidence-and-completion-honesty.md`](54-evidence-and-completion-honesty.md)                                   | 54 — A completion claim needs observable evidence                                     |
| [`55-akinator-station-discipline.md`](55-akinator-station-discipline.md)                                           | 55 — Akinator station discipline                                                      |
| [`56-model-reasoning-never-in-the-answer.md`](56-model-reasoning-never-in-the-answer.md)                           | 56 — A model's reasoning never reaches the answer                                     |
| [`57-memory-and-context-pack-integrity.md`](57-memory-and-context-pack-integrity.md)                               | 57 — Memory and context packs are stored whole and retrieved by relevance             |

## Rule file format

Every numbered file uses the same sections, in this order:

- **Purpose** — the one-paragraph reason the rule exists.
- **Applies to** — which workspaces / file globs / layers it governs.
- **Mandatory rules** — numbered MUSTs.
- **Prohibited patterns** — the specific anti-patterns that fail review.
- **Correct pattern** — a short, ClawAI-grounded path or code example.
- **Enforcement** — the mechanism that catches a violation (see below).
- **Related skills** — pointers into `skills/`.
- **Related context** — pointers into `CLAUDE.md`, `docs/`, `.ai/`.
- **Definition of done** — the checklist for "this rule is satisfied."

## Enforcement mechanisms

Each rule declares how it is enforced. A rule with no automatable check says so
explicitly and falls back to review. The mechanism vocabulary:

| Mechanism             | What it means                                                             |
| --------------------- | ------------------------------------------------------------------------- |
| **Oxlint**            | Oxlint rule in `oxlint.config.mts` / `.oxlintrc.json`.                    |
| **TS config**         | `tsconfig` strictness / TypeScript 7 typecheck (`npm run typecheck`).     |
| **Unit test**         | Vitest assertion (every workspace).                                       |
| **Architecture test** | A test that asserts structure (layering, boundaries, no cross-DB import). |
| **Knowledge check**   | `npm run knowledge:check` / `knowledge:verify` against `.ai/manifests/`.  |
| **CI job**            | A `.github/workflows/ci.yml` job (lint / typecheck / test / build).       |
| **Git hook**          | Pre-commit / pre-push hook (the per-folder gate).                         |
| **Review checklist**  | Human/agent review — used only when no automated check is feasible.       |

Enforcement points to a real gate. `npm run release:preflight` runs the full
gate set; the per-touched-folder gate (`npm run affected:*`) is the routine bar
before every commit.

## Exceptions and waivers

Rules are strict but not infinite. When a rule genuinely cannot be met, follow
the documented waiver process in [`25-exceptions-and-waivers.md`](25-exceptions-and-waivers.md).
No silent bypasses: an undocumented `eslint-disable`, `@ts-expect-error`, or
`--no-verify` is a defect, not a waiver.
| [`59-chat-surfaces-are-one-pipeline.md`](59-chat-surfaces-are-one-pipeline.md) | Compare/Consensus/Escalation/labs/judge are surfaces over normal chat: shared gateways, thread resolver, DTO fragments and composer spread; unavailable Judge output is never verified; guard spec |
| [`60-qa-evidence-is-mandatory-and-machine-checked.md`](60-qa-evidence-is-mandatory-and-machine-checked.md) | STRICT: fifteen QA lanes (unit, manual API, manual browser, e2e, RBAC+plans, device matrix, UAT, product, business, regression, security, perf, i18n, docs) recorded per batch in docs/qa-evidence and checked by CI |
| [`61-threads-account-deletion.md`](61-threads-account-deletion.md) | Auth outbox, typed deletion event, idempotent service consumers, hashed tombstones, anonymous public retention, and private artifact erasure |
| [`62-portal-shell-must-never-scroll-as-a-document.md`](62-portal-shell-must-never-scroll-as-a-document.md) | PortalShell stays `relative h-dvh overflow-clip`; absolute/sr-only content must not stretch the document; responsive audit checks scrollHeight and scrollWidth |
| [`63-docs-move-with-code.md`](63-docs-move-with-code.md) | NON-NEGOTIABLE: every doc that describes a change is accurate in the same commit; `Docs:` trailer on every commit; `docs:impact`, `docs:refs`, counts and duplication checks in the hooks and CI (ADR-170) |
| [`64-subagent-model-selection.md`](64-subagent-model-selection.md) | NON-NEGOTIABLE: Haiku 5.5 for read-only subagents; main model for code and QA (Playwright, manual, API, automation); medium effort; gate ladder Haiku 5.5 → Sonnet 5.6 → high effort → Opus 5.6 low/medium → ask the owner; never Fable-class or `xhigh`/`max` as subagents. |
| [`65-akinator-runs-on-every-change.md`](65-akinator-runs-on-every-change.md) | NON-NEGOTIABLE: the full Akinator pass (ask, resolve, audit, plan, implement, document, skillify, rule, contextify, memoize, index+sync, verify) runs on every change, every agent, every tool, with no command; the in-repo skills/akinator is the source (ADR-207) |
| [`66-every-flagship-feature-ships-a-public-marketing-page.md`](66-every-flagship-feature-ships-a-public-marketing-page.md) | NON-NEGOTIABLE: a new flagship/core/big feature or product introduction ships, in the same change, an indexable public marketing page: registries, footer, sitemap, llms.txt, video, real screenshots, 13 locales, RTL, Lighthouse, QA checklist (ADR-208) |
| [`67-turn-intent-is-semantic-keywords-are-only-the-fallback.md`](67-turn-intent-is-semantic-keywords-are-only-the-fallback.md) | STRICT: a model decides whether a turn makes text, image, video, audio or a file, in any language; keyword gates run only when it did not answer; a MODEL TEXT intent is never re-routed to a generator (ADR-218) |
| [`68-internal-surfaces-stay-internal.md`](68-internal-surfaces-stay-internal.md) | STRICT: only nginx 80/443 face the internet (every other prod port on loopback, DOCKER-USER firewall on the host), every data store has a credential (Redis `requirepass`), every internal route requires the service token, SSH keys only (incident 2026-11-27, ADR-222) |
| [`69-security-pass-on-every-change.md`](69-security-pass-on-every-change.md) | NON-NEGOTIABLE: every change gets the security pass (`npm run security:check`, attack-surface research, abuse tests first, a penetration-style trial, stress and performance numbers, patch the root cause); no scanner or alert left red; gitleaks and `npm audit` at pre-commit, pre-push, CI and weekly; SKIPPED is never PASS (skills/secure-every-change.md) |
| [`70-dependency-upgrades-only-move-up.md`](70-dependency-upgrades-only-move-up.md) | NON-NEGOTIABLE: dependencies and action pins never go down; all open dependency PRs and alerts land in one commit; framework families stay aligned; the lockfile is checked for drops and stale entries; majors are reviewed; `tools/deps/no-downgrade.mjs` runs at pre-commit, pre-push and CI (ADR-241) |
| [`71-admins-choose-models-from-the-shared-picker.md`](71-admins-choose-models-from-the-shared-picker.md) | STRICT: a model is picked from the chat dropdown, never typed and never from a list a screen built itself, for admins and users; the server checks the choice; a repo-wide test reads every screen |
| [`72-production-images-install-from-the-lockfile.md`](72-production-images-install-from-the-lockfile.md) | Every production image installs with `npm ci` from the lockfile, ships production dependencies only, no npm, a non-root default user, and fixes image-scan findings at the root |
| [`73-every-byte-a-user-hands-us-is-scanned-before-use.md`](73-every-byte-a-user-hands-us-is-scanned-before-use.md) | NON-NEGOTIABLE: every byte a user, a stranger or a third party can hand us (multipart, raw chunk, base64, NDJSON, archive entry, fetched URL, relay to Drive or a provider) is cleared by filename, magic-byte, archive-bomb and ClamAV checks before it is stored, parsed, transcribed or forwarded; scanner unknown means refuse; one scanner per trust zone; production refuses `CLAMAV_ENABLED=false`; every entry point is in `upload-entry-points-scanned.test.mjs` with its scan site (incident 2026-12-03) |
| [`74-pentest-reports-stay-local.md`](74-pentest-reports-stay-local.md) | NON-NEGOTIABLE: a raw pentest report (hostnames, requests, keys, missing defences) never enters git; it lives in the git-ignored `.clawai-lab/`, and only the control that was built is documented |
| [`75-a-new-service-is-not-done-until-it-runs-in-production.md`](75-a-new-service-is-not-done-until-it-runs-in-production.md) | NON-NEGOTIABLE: a new `apps/claw-*` service is in the prod compose, the prod `.env` manifest and installers, its database started once, and healthy on the server before it is called deployed; a guard fails the build when a service has a Dockerfile but no prod wiring |
| [`76-business-and-operational-numbers-are-registry-settings.md`](76-business-and-operational-numbers-are-registry-settings.md) | STRICT: every business or operational number is an admin-editable registry setting with a seeded default, bounds from the server and an audited history; constants only for invariants with a note; env vars only for secrets and bootstrap; a ratchet freezes existing constants; a trade-off note and a 2-3 agent panel for schema, money, contract or 10+ file changes (ADR-295) |
| [`77-work-lands-in-small-slices.md`](77-work-lands-in-small-slices.md) | STRICT: work lands as one-concern slices (`slice/<name>` branch, worktree, ledger entry), scoped checks, 4 heavy-job slots, one dev-stack lease, pushed straight to `main` by the lead with no pull request and every GitHub check read, `slice:status` exits 0 before a batch is done (ADR-294); `git pull` before doing anything (`npm run main:pull` with unsaved work); no push while the newest `main` CI run is still going |
| [`78-a-generated-video-is-a-checked-storyboard.md`](78-a-generated-video-is-a-checked-storyboard.md) | STRICT: a generated video is a zod-checked storyboard (fixed lists, hard limits, never run as code); filmed first, drawn second; one project, one payer, Start charges nothing and each paid step holds and settles its own money; a step is bought once; a price per size (a size with no row bills at the family's dearest, only a model outside every family is refused); one scene per worker job through file-service; every byte scanned (ADR-329; built and switched off) |
| [`79-every-progress-answer-shows-the-board.md`](79-every-progress-answer-shows-the-board.md) | STRICT: every new chat opens with the progress board and it is re-sent every 2 minutes while work runs; work with two or more parts is shown as a board with bars (`npm run progress:board`), every task and sub-task on it, each step read from evidence, checked every 30 seconds while the owner follows it (skills/show-the-progress-board.md) |
| [`80-the-node-version-lives-in-one-place.md`](80-the-node-version-lives-in-one-place.md) | STRICT: the Node.js version is written only in `.nvmrc`; `npm run node:bump` updates it; a test refuses any other written version (ADR-330) |
| [`81-the-developer-disk-is-kept-clean.md`](81-the-developer-disk-is-kept-clean.md) | STRICT: agents remove their temp copies; `npm run disk:check` / `disk:clean`; no `system prune -a` or `volume prune`; compaction only when nobody is working |
