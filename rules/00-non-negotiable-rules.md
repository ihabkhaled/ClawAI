# 00 — Non-Negotiable Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](65-akinator-runs-on-every-change.md)).**
>
> **Every big task runs as parallel slices, with no reminder ([rule 48](48-lint-and-test-only-what-changed.md#parallel-slices)).** One orchestrator splits, reviews, merges and commits; at least 3 to 4 sub-agents per big feature, refilled as they finish. Haiku reads (never QA), Sonnet normal, Opus hard; medium effort.

## Purpose

These are the hard blockers. Each one, alone, fails review and blocks delivery
regardless of how good the rest of the change is. They sit at the top of the
authority order together with [`AGENTS.md`](../AGENTS.md), the canonical router
([ADR-170](../docs/13-adr/adr-170-agents-md-is-the-canonical-router.md)). There is no
situational bypass. If you think you have found one, you have found a bug in the
change, not an exception to the rule.

## Applies to

Every workspace — every `apps/claw-*` service, `apps/claw-frontend`, every
`packages/shared-*` — and every script, config, workflow and doc in the repo.

## Mandatory rules

**Before all of them:** reply in headache mode, always ([rules/29](29-communication-style.md)): short numbered
points, clear enough to act on.

1. **Run knowledge context first.** Before any change, run
   `npm run knowledge:context -- --task="…"` and read `.ai/local/current-context.md`.
2. **A test for every change.** New/changed behavior ships with a new/changed
   Vitest test. Coverage may not drop below the per-workspace floor.
3. **i18n for all user-facing text.** Every string a user can see is rendered via
   `t('key')` and exists in all 13 locale files (`en, ar, de, es, fa, fr, hi, it, ja, pt, ru, th, zh`).
4. **TSX = render only.** `.tsx` files contain component render composition and a
   single controller hook — no business logic, no inline hooks/types/consts.
5. **Land through the hooks.** Commit and push; the hooks run the gates the change
   type needs, scoped to what changed, and CI runs the rest
   ([rules/23](23-git-commits-hooks-and-release-gates.md#gate-matrix-by-change-type)).
   Never run all-workspace gates for a scoped change, and never re-run a gate
   already proven green over the same tree.
6. **Strict equality only** — `===` / `!==`, never `==` / `!=`.
7. **No `process.env` outside AppConfig** — read config through the Zod-validated
   `AppConfig` provider.
8. **No `console.log`** — backend uses NestJS `Logger`; frontend uses the logger
   utility. Only `console.warn` / `console.error`, and only where already tolerated.
9. **No cross-DB access.** A service touches only its own database. Reach other
   data via HTTP or a RabbitMQ event on `claw.events` — never another service's DB. The old
   `apps/<service>/deprecated-prisma7-migrations/` is reference only: never used, run, edited, added to, copied
   into an image or named by a script or config ([52](52-every-schema-ships-a-migration.md)).
10. **No business logic in controllers.** Controllers extract params, call one
    service method, return. No `try/catch`, no `throw`, no branching logic.
11. **No DB calls outside repositories.** Prisma/Mongoose calls live only in
    `*.repository.ts`. Services and managers call repositories, never the client.
12. **No secret logging or exposure.** Never log or return tokens, passwords,
    refresh tokens, API keys, or encrypted config to any client or log sink.
13. **Every change carries its knowledge delta.** A change is the code _plus_ the
    knowledge that lets the next agent act on it in seconds. In the same commit,
    update whichever apply: the service's `CLAUDE.md`, its service guide, the
    governing `rules/*.md`, the matching `skills/*.md`, the relevant `context/*.md`,
    and the regenerated `.ai/**`. A repeatable new procedure gets a skill; a new
    constraint gets a rule; both must be reachable from their index. Record the
    _why_, the rejected alternatives, and the operational consequence — see
    [33-knowledge-compounding-and-context-velocity.md](33-knowledge-compounding-and-context-velocity.md).
14. **The QA team walk, with evidence.** No change is done until you have been
    every QA hat over it — manual, API, UI, UX, responsive (≥3 widths per
    platform, both orientations, plus RTL), UAT, regression, RBAC across roles
    _and_ plan tiers, security, performance, stress — and every claim in the
    report carries real evidence: the exact command and its output, a screenshot
    per breakpoint, the log line proving the branch ran. A lane you could not run
    is reported as not run; a result you did not observe is never written. See
    [49-qa-team-discipline-and-test-evidence.md](49-qa-team-discipline-and-test-evidence.md)
    and the record [rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md) requires.
15. **Docs move with code.** Every document that describes what a change touches
    is accurate in the same commit, and the commit carries a `Docs:` trailer —
    `Docs: updated <what>` or `Docs: none — <specific reason>`. The hooks and CI
    reject stale references, hand-written counts, copied sections and a missing or
    bare trailer ([rules/63](63-docs-move-with-code.md)).
16. **Chat surfaces are one pipeline.** A change to normal chat reaches Compare,
    Consensus, Escalation, the labs and the judge through shared code
    ([rules/59](59-chat-surfaces-are-one-pipeline.md)).
17. **Every change gets the security pass.** `npm run security:check`, the
    change's threats tested through the real entry point, and no scanner or
    GitHub alert left red; a check that could not run is reported as SKIPPED,
    never as passed ([rules/69](69-security-pass-on-every-change.md)).
18. **Dependencies only move up.** No `package.json` spec, locked version or
    action pin goes down; open dependency PRs are applied together, never merged
    one by one; `npm run deps:check` proves it
    ([rules/70](70-dependency-upgrades-only-move-up.md)).
19. **Every byte a user hands us is scanned before use.** Multipart, raw chunks,
    base64 or NDJSON fields, archive entries, bytes fetched from a user's URL and
    bytes relayed to Drive or a provider are stored, parsed, transcribed or forwarded
    only after the filename, magic-byte, archive-bomb and ClamAV checks say CLEAN;
    a scanner that is down or unsure refuses; a new entry point is listed in the
    guard with its scan site in the same change
    ([rules/73](73-every-byte-a-user-hands-us-is-scanned-before-use.md)).
20. **A pentest report is never committed.** Raw reports (hostnames, requests,
    keys, missing defences) live in the git-ignored `.clawai-lab/`; only the control
    that was built is documented
    ([rules/74](74-pentest-reports-stay-local.md)).
21. **A new service is not done until it runs in production.** Compose files,
    the production `.env` manifest, the installers, its database started once, and
    a healthy container on the server are all verified, not assumed
    ([rules/75](75-a-new-service-is-not-done-until-it-runs-in-production.md)).
22. **A model is picked from the chat dropdown, never typed.** Every screen that
    chooses a model uses the shared picker, builds no list of its own, and the
    server checks the choice against the catalogue
    ([rules/71](71-admins-choose-models-from-the-shared-picker.md),
    [skill](../skills/pick-a-model-with-the-chat-dropdown.md)).
23. **Business and operational numbers are registry settings.** A limit, cap,
    threshold, timeout, retry count, retention period or rate is an admin-editable,
    audited registry setting with a seeded default, never a new constant or env var;
    constants stay only for invariants, with a `// invariant(<category>): <why>` note
    ([rules/76](76-business-and-operational-numbers-are-registry-settings.md),
    [skill](../skills/convert-a-constant-to-a-setting.md)).
24. **Work lands in small slices.** One concern per `slice/<name>` branch and
    worktree, scoped checks, pushed straight to `main` by the lead once `main` is green
    (no pull request), and a batch is never called done while `npm run slice:status` exits 1
    ([rules/77](77-work-lands-in-small-slices.md)).

## Prohibited patterns

- `--no-verify` or any git-hook bypass to land a change.
- Leaving a commit unpushed while starting the next one. One commit, one push:
  CI only sees what is pushed, so a local stack is a stack of unverified commits.
- `eslint-disable` / `eslint-disable-next-line` to silence a real finding.
- `@ts-ignore`, or `@ts-expect-error` without an approved waiver.
- `any`, or `as unknown as X` casts.
- String-literal union types for domain values (use an enum).
- Shipping a feature, flagship or migration with **zero** diff under `rules/`,
  `skills/`, `docs/`, `context/` or `.ai/` — and no stated reason why none applied.
- "I'll document it in a follow-up." The follow-up does not happen.
- A new `rules/*.md` or `skills/*.md` that no index references.
- A new tunable-looking numeric constant or env var that is not a registry key and has no
  `invariant(...)` note; a multi-concern batch instead of slices.
- Hand-editing anything under `.ai/**` or the inventory snapshot.
- "Tested and working" with nothing behind it — and reporting a check, a
  screenshot, a number or a lane you did not actually run.

## Correct pattern

```bash
# The routine loop for any change:
npm run knowledge:context -- --task="add criticModel to compare DTO"
# … implement inside apps/claw-chat-service only, with its tests and docs …
git add <explicit paths>
git commit   # hooks: lint, secret scan, knowledge + docs checks, typecheck; Docs: trailer
git push     # hooks: related tests, build; then CI
```

## Enforcement

- 1, 5 → **Git hooks** (`.husky/*`, `tools/gates/*`) + **CI** (`CI success`).
- 2 → **Unit test** + **CI job** (coverage floor, changed-lines coverage, rules/22).
- 3 → **Knowledge check** (`.ai/manifests/i18n.json`) + **Unit test** (i18n audit).
- 4, 6, 8, 10, 11 → **Oxlint** (`no-restricted-syntax`, `no-console`, `eqeqeq`).
- 7 → **Oxlint** + **Review checklist**.
- 9 → **Architecture test** + **Review checklist**.
- 12 → **Oxlint** (Pino redaction config) + **Review checklist**.
- Prohibited casts/unions → **Oxlint** + **TS config** (`npm run typecheck`).
- 13 → **Knowledge check** (`npm run knowledge:coverage`, CI + unit suite — kept
  out of the hooks so the commit path stays fast) + **Review checklist**.
- 14 → **CI job** (`qa-evidence`, rules/60) + **Review checklist**.
- 15 → **commit-msg hook** (`docs:impact`) + **knowledge:verify** (`docs:refs`,
  counts, duplication) in the hooks and CI.
- 16 → **Unit tests** named in rules/59 + **Review checklist**.
- 17 → **Git hooks** (gitleaks at pre-commit; audit and gitleaks over the outgoing
  commits at pre-push) + **CI** (`secrets`, `codeql`, `osv-scan`, the weekly
  `security-scan` workflow) + **Review checklist**.
- 19 → **Architecture test** (`tools/__tests__/upload-entry-points-scanned.test.mjs`,
  `npm run knowledge:test`, CI `ai-native-os`) + the abuse tests of each scan site.
- 22 → **Architecture test** (`tools/__tests__/model-choice-uses-the-chat-dropdown.test.mjs`).
- 23 → **Tunables ratchet** (`npm run tunables:check`, added with rule 76; not yet a CI step, owner approval pending)
  - **Review checklist**.
- 24 → **Slice tools** (`slice:check`, `slice:status`, `tools/slice/`) + **Git hooks** and **CI** on every slice pull
  request; GitHub auto-merge and branch protection are not on until the owner approves.

## Related skills

- [04-debug-toolkit](../skills/04-debug-toolkit.md) — verify logs/DB before guessing.
- [05-qa-toolkit](../skills/05-qa-toolkit.md) — the QA script bar.
- [run-the-qa-team](../skills/run-the-qa-team.md) — every QA hat over a change, and the evidence each one produces.

## Related context

- [`AGENTS.md`](../AGENTS.md) — the canonical router and its prohibition list.
- `.ai/BOOTSTRAP.md`, `.ai/manifests/governance.json`.

## Definition of done

- [ ] `knowledge:context` was run and its output read before coding.
- [ ] Every blocker above is provably satisfied for the diff.
- [ ] Landed through the hooks with a valid `Docs:` trailer; no `--no-verify`.
- [ ] Every commit pushed before the next was started —
      `git log --oneline origin/<branch>..HEAD` is empty.
- [ ] No prohibited pattern present anywhere in the diff.
- [ ] The knowledge delta landed in the same commit, and `npm run knowledge:coverage` passes.
- [ ] The QA team walk was done against the running stack and every claim in the
      report has its evidence line; any lane that could not run is named as unproven.
