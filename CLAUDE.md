# ClawAI — Claude Code notes

**Start at [`AGENTS.md`](AGENTS.md).** It is the canonical router for every agent:
identity, authority order, first command, how a change lands, the absolute
prohibitions and where everything lives. This file adds only what is specific to
working in Claude Code, plus a compact index
([ADR-170](docs/13-adr/adr-170-agents-md-is-the-canonical-router.md)).

> **Headache mode is always on, top priority with Akinator ([rule 29](rules/29-communication-style.md)).** Reply in
> short numbered points, one per task: what it is and its status. Never a wall of text or a big table, never so
> cut that it is unclear. No command or plugin is needed.

> **Before you finish any change, update every doc it makes stale (rule 63). The hooks will reject it otherwise.**
>
> **Testing is not optional.** Before any change is called done, walk all 15 QA lanes
> and record them in `docs/qa-evidence/<date>-<slug>.md` (`npm run qa:evidence:new`).
> CI rejects a feat/fix push without a valid record. Read
> [`QA-WORKFLOW.md`](QA-WORKFLOW.md) and
> [rules/60](rules/60-qa-evidence-is-mandatory-and-machine-checked.md) first.

> **The security pass runs on every change, with no command ([rule 69](rules/69-security-pass-on-every-change.md)).**
> `npm run security:check`, the change's threats tested through the real entry point, and no scanner or GitHub alert
> left red; SKIPPED is never PASS. Runbook: [`skills/secure-every-change.md`](skills/secure-every-change.md).

> **Every byte a user hands us is scanned before use ([rule 73](rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)).**
> Multipart, raw chunks, base64 or NDJSON fields, archive entries, bytes fetched from a link and bytes relayed to Drive or a
> provider are cleared by ClamAV and the multi-check pipeline before they are stored, parsed or forwarded; a scanner that is
> down or unsure refuses; a new entry point is listed in the guard
> (`tools/__tests__/upload-entry-points-scanned.test.mjs`) with its scan site. Runbook: [`skills/add-an-upload-path.md`](skills/add-an-upload-path.md), table:
> [`context/upload-entry-points.md`](context/upload-entry-points.md).

> **A model is picked from the chat dropdown, never typed ([rule 71](rules/71-admins-choose-models-from-the-shared-picker.md)).**
> Every screen that chooses a model imports `ModelPicker`; no text box, no `<Select>` or button list of its own, and the
> server checks the choice. Runbook: [`skills/pick-a-model-with-the-chat-dropdown.md`](skills/pick-a-model-with-the-chat-dropdown.md).

> **Akinator runs on every change, with no command ([rule 65](rules/65-akinator-runs-on-every-change.md)).** The plugin is optional: the in-repo
> [`skills/akinator/SKILL.md`](skills/akinator/SKILL.md) is the source. A new flagship or big feature ships its public marketing page in the
> same change ([rule 66](rules/66-every-flagship-feature-ships-a-public-marketing-page.md)).

> **Every tunable number is a registry setting, never a constant or an env var ([rule 76](rules/76-business-and-operational-numbers-are-registry-settings.md)).**
> Limits, caps, thresholds, timeouts, retry counts, retention and rates are admin-editable, audited settings with a seeded
> default (`@claw/shared-settings`); constants stay only for invariants, with `// invariant(<category>): <why>`; env vars only for
> secrets and bootstrap. `npm run tunables:check` freezes the old ones (also a CI policy step). Runbook:
> [`skills/convert-a-constant-to-a-setting.md`](skills/convert-a-constant-to-a-setting.md).

> **Work lands in small slices ([rule 77](rules/77-work-lands-in-small-slices.md)).** All work sits in the **main folder
> on `main`**, visible in Source Control, never in side copies; heavy jobs go through `npm run slice:queue`, finished work is pushed at once by the lead with
> **no pull request** (2 to 3 related slices per commit, one landing at a time, every GitHub check read), and a batch is not done while
> `npm run slice:status` exits 1. **Nobody waits idle for a deployment** (item 19).
> **Never check the whole codebase locally** (rule 77 item 14): only changed files and their workspaces; GitHub CI runs the rest.

> **Every new chat opens with the progress board, re-sent every 2 minutes while work runs ([rule 79](rules/79-every-progress-answer-shows-the-board.md)).**
> Every task, sub-task and agent, drawn by `npm run progress:board`, never by hand. Runbook:
> [`skills/show-the-progress-board.md`](skills/show-the-progress-board.md).

> **Big tasks run as parallel slices, unasked ([rule 48](rules/48-lint-and-test-only-what-changed.md#parallel-slices)).**
> One orchestrator commits; 3 to 4+ sub-agents per big feature; Haiku reads, never QA. See [slices](skills/run-parallel-slices.md).
> **Testing is VERY STRICT ([workflow](rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds)):** 8-10 agents,
> test all, fix all at once, one push, prod smoke only. See [test rounds](skills/run-parallel-test-rounds.md).

## Read order for a task

1. `npm run knowledge:context -- --task="<task>"`, then `.ai/local/current-context.md`.
2. [`rules/00-non-negotiable-rules.md`](rules/00-non-negotiable-rules.md).
3. The rules and skills the context file names; the touched workspace's own
   `CLAUDE.md` and generated `AGENTS.md`.
4. Work arriving as a document (prompt pack, plan, brief):
   [rules/26](rules/26-prompt-pack-intake-protocol.md) before any code.

## Working in Claude Code

- **Land through the hooks.** `git add <explicit paths>` → `git commit` → `git push`.
  The hooks gate the change for its type
  ([rules/23 gate matrix](rules/23-git-commits-hooks-and-release-gates.md#gate-matrix-by-change-type));
  do not pre-run the same gates by hand. Every commit carries a `Docs:` trailer
  ([rules/63](rules/63-docs-move-with-code.md)).
- **A push whose pre-push runs for minutes can lose its connection** and exit 141
  after printing `pre-push OK`. Run `npm run gates:receipt` first: it proves the
  tree once and the push then skips those gates. Always check the push's real exit
  code and `git log origin/<branch>..HEAD`, never a summary.
- **Background only long jobs**, announce them in one line, and read their real
  exit code. Never edit files that a running hook or test run is reading.
- **Subagents**: in parallel, each with a stated scope and owned files
  ([parallel slices](rules/48-lint-and-test-only-what-changed.md#parallel-slices)).
- **Subagent models, every agent and tool** ([rules/64](rules/64-subagent-model-selection.md),
  [skill](skills/choose-the-subagent-model.md)): **Haiku 5.5** for read-only work; the main model (or
  `sonnet`/`opus`) for writing code and for Playwright, manual, API and automation QA, never Haiku there; medium effort; gates climb Haiku → Sonnet → Sonnet high effort → Opus low/medium,
  only on a real failure; never Fable-class or `xhigh`/`max` as subagents; unsure: ask the owner
  (`<Model X> at <effort> failed on <gate>: <error>. Try <Model Y> at <effort Z>?`).
- **Fresh worktree**: `npm ci`, then `npm run affected:shared-build` and
  `npm run prisma:generate --workspaces --if-present` before trusting a gate.
  Never commit while a background agent writes in the same tree.
- **QA logins** for claw-ai.co (admin plus Pro, Starter and Free users) are in `.clawai-lab/qa-accounts/accounts.txt`, git-ignored.
  Read them from there, never ask again, never print or commit them
  ([skills/run-the-qa-team.md](skills/run-the-qa-team.md)).
- **Never** `--no-verify` or any other hook bypass
  ([ADR-061](docs/13-adr/adr-061-git-hook-policy-no-bypass.md)).

## Per-workspace rules still apply

Each workspace carries its own `CLAUDE.md` and a generated `AGENTS.md` with
service-local constraints (chat-service's token-deduction chokepoint,
payment-service's card-data rules, llamacpp's Debian requirement, …). Read the one
for the workspace you touch.

## Index

- **Node version:** `.nvmrc` only ([rules/80](rules/80-the-node-version-lives-in-one-place.md))
- **Blockers:** [rules/00-non-negotiable-rules.md](rules/00-non-negotiable-rules.md) ·
  rule index [rules/README.md](rules/README.md) ·
  [engineering mindsets](rules/27-engineering-mindsets.md)
- **Parallel slices:** [rules/48](rules/48-lint-and-test-only-what-changed.md#parallel-slices)
- **Subagent models:** [rules/64](rules/64-subagent-model-selection.md) ·
  [skills/choose-the-subagent-model.md](skills/choose-the-subagent-model.md) ·
  [context/subagent-model-ladder.md](context/subagent-model-ladder.md)
- **Landing a change, hooks, CI:** [rules/23](rules/23-git-commits-hooks-and-release-gates.md) ·
  [rules/77 slices](rules/77-work-lands-in-small-slices.md) ·
  [rules/34](rules/34-gate-economy-and-machine-resources.md) ·
  [rules/48](rules/48-lint-and-test-only-what-changed.md) ·
  [CI pipeline](docs/08-runtime-devops/ci-cd-pipeline.md)
- **Always-on passes:** [rules/65 Akinator](rules/65-akinator-runs-on-every-change.md) · [skills/akinator](skills/akinator/SKILL.md) ·
  [where it triggers](context/akinator-always-on.md) · [rules/66 marketing page](rules/66-every-flagship-feature-ships-a-public-marketing-page.md) ·
  [skill](skills/ship-a-feature-marketing-page.md) ·
  [rules/69 security pass](rules/69-security-pass-on-every-change.md) · [skill](skills/secure-every-change.md) ·
  [rules/73 every byte scanned](rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) · [skill](skills/add-an-upload-path.md) ·
  [entry points](context/upload-entry-points.md)
- **Docs and knowledge:** [rules/63](rules/63-docs-move-with-code.md) ·
  [rules/33](rules/33-knowledge-compounding-and-context-velocity.md) ·
  [rules/24](rules/24-generated-files-and-knowledge-freshness.md) ·
  [skills/grow-the-knowledge-layer.md](skills/grow-the-knowledge-layer.md) · `npm run record`
- **QA and testing:** [QA-WORKFLOW.md](QA-WORKFLOW.md) ·
  [rules/60](rules/60-qa-evidence-is-mandatory-and-machine-checked.md) ·
  [rules/49](rules/49-qa-team-discipline-and-test-evidence.md) ·
  [rules/44](rules/44-live-verification-before-done.md) ·
  [rules/22 coverage](rules/22-testing-and-coverage.md) ·
  [skills/run-the-qa-team.md](skills/run-the-qa-team.md)
- **Planning:** [rules/01-planning-rules.md](rules/01-planning-rules.md) ·
  [rules/01-task-intake-and-planning.md](rules/01-task-intake-and-planning.md)
- **Backend layering:** [rules/02](rules/02-backend-rules.md), [rules/07](rules/07-backend-controllers-and-transport.md)–[rules/11](rules/11-dtos-and-validation.md) ·
  declarations [rules/12](rules/12-types-enums-constants-and-declaration-ownership.md) ·
  library wrappers [rules/13](rules/13-external-library-wrappers-and-adapters.md) ·
  shared packages [rules/14](rules/14-shared-packages.md)
- **Choosing a model in any UI:** [rules/71](rules/71-admins-choose-models-from-the-shared-picker.md) ·
  [skill](skills/pick-a-model-with-the-chat-dropdown.md)
- **Frontend:** [rules/03](rules/03-frontend-rules.md), [rules/04](rules/04-nextjs-app-router.md)–[rules/06](rules/06-frontend-queries-and-cache.md) ·
  bundle weight [rules/47](rules/47-client-bundle-weight-and-barrel-boundaries.md)
- **Chat:** every surface shares one pipeline — [rules/59](rules/59-chat-surfaces-are-one-pipeline.md) ·
  [parity map](context/chat-surface-parity-map.md) ·
  [skill](skills/propagate-a-chat-change-to-every-mode.md)
- **Config, auth, events:** [rules/15](rules/15-configuration-and-environment.md) ·
  [rules/76 tunable numbers are settings](rules/76-business-and-operational-numbers-are-registry-settings.md) ·
  [rules/16](rules/16-authentication-and-authorization.md) ·
  [rules/17](rules/17-rabbitmq-events-and-jobs.md) ·
  [env vars](docs/06-data/environment-variables.md)
- **Errors, logging, i18n, security:** [rules/18](rules/18-error-handling-and-reliability.md) ·
  [rules/19](rules/19-logging-observability-and-redaction.md) ·
  [rules/20](rules/20-i18n-and-user-facing-messages.md) ·
  [rules/08](rules/08-security-rules.md) · [rules/21](rules/21-security-and-secrets.md) ·
  [rules/69](rules/69-security-pass-on-every-change.md)
- **Money:** [rules/28](rules/28-billing-integrity-and-api-contracts.md) ·
  [billing threat model](docs/03-architecture/billing-threat-model.md) ·
  [plan numbers](docs/business/README.md) ·
  display vs settlement currency [rules/45](rules/45-display-currency-versus-settlement-currency.md) ·
  token quotas [rules/46](rules/46-token-quota-enforcement-and-window-integrity.md)
- **Attachments, login, research, routing:**
  [rules/42](rules/42-attachment-understanding.md) ·
  [rules/43](rules/43-account-state-disclosure-and-transactional-email.md) ·
  [rules/50](rules/50-agentic-research-loop-and-narration.md) ·
  [rules/51](rules/51-router-candidates-and-model-window-fit.md)
- **Infra delivery checklist** (env, installers, every compose file, nginx, health,
  CI, TLS, i18n, migrations, seeds): [rules/05](rules/05-infra-rules.md) ·
  **a new service, every place incl. the production `.env`:**
  [skills/add-a-new-service.md](skills/add-a-new-service.md) ·
  [env ownership](context/environment-ownership-map.md)
- **Refactors, exceptions, AdSense, worktree PRs:** [rules/09](rules/09-refactor-rules.md) ·
  [rules/25](rules/25-exceptions-and-waivers.md) ·
  [rules/38](rules/38-adsense-eligibility-and-low-value-content.md) ·
  [rules/39](rules/39-worktree-branch-completion-pr-and-release-notes.md)
- **Maps:** [architecture](context/architecture-map.md) ·
  [services](context/service-catalog.md) · [workspaces](context/workspace-map.md) ·
  [ports](context/port-and-service-map.md) · [permissions](context/permission-map.md) ·
  [events](context/event-flow-map.md) · [databases](context/database-ownership-map.md) ·
  [codebase navigation](context/codebase-navigation.md) · [task router](context/task-router.md) ·
  [load-bearing facts](context/load-bearing-facts.md)
- **Architecture docs:** [data flow](docs/03-architecture/end-to-end-data-flow.md) ·
  [routing engine](docs/03-architecture/routing-engine.md) ·
  [model catalog](docs/03-architecture/model-catalog-architecture.md) ·
  [runtime progress](docs/03-architecture/runtime-progress.md) ·
  [metrics](docs/08-runtime-devops/metrics-and-dashboards.md) ·
  [nginx](docs/08-runtime-devops/nginx-reference.md) ·
  [docker](docs/08-runtime-devops/docker-guide.md) ·
  [build system](docs/08-runtime-devops/build-system.md) ·
  [TLS](docs/08-runtime-devops/tls-setup.md)
- **Product:** [vision](docs/01-executive-context/product-vision.md) ·
  [flagships](docs/02-business-product/flagship-features.md) ·
  [Threads spec](docs/02-business-product/clawai-threads-product-spec.md)
- **Decisions and runbooks:** [ADR index](docs/13-adr/adr-index.md) ·
  [runbooks](docs/11-runbooks/README.md) · [skills index](skills/00-index.md)
- **Per service:** `docs/04-backend/service-guide-<name>.md` · `apps/claw-<name>/CLAUDE.md`

## Honest status

Where something is partially built, the docs say so. Report the same way: a
skipped step is reported as skipped, a failing test with its output. "Done" means
gated, committed, pushed and CI green.

## Communication style (mandatory)

Headache mode, every reply: short numbered points that say what each task is and where it stands.
`Blocked: <the actual thing>.` when blocked. One short line before each step, never silent
([rules/29](rules/29-communication-style.md) ·
[skills/communicate-briefly](skills/communicate-briefly.md)).
