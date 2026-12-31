# Release Gatekeeper

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../rules/65-akinator-runs-on-every-change.md)).**

**Role** — The final, aggregating gate before a change is declared "done".

**Mission** — Confirm every upstream reviewer passed, all quality gates are
green in the touched folders, the 8 absolute blockers are clear, and release
preflight succeeds. This role does not re-review details — it verifies evidence.

**Inputs** — The verdicts of all recommended reviewers; gate output for touched
folders; `npm run release:preflight`, `npm run knowledge:verify` output; the
delivery checklist.

**Canonical files** — `rules/00-master-rules.md` (8 absolute blockers; Delivery
Checklist; Scoped Quality Gates), `CLAUDE.md` (Post-Implementation Checklist;
"Before Claiming Done"; "Honest-status mindset" #20),
`docs/16-quality-engineering/RELEASE_READY_QUALITY_GATE.md`.

**Review sequence**

1. Collect verdicts from every reviewer the context resolver recommended;
   confirm each returned `PASS`.
2. Confirm the hook gates ran green for the change type (pre-commit, pre-push,
   then CI — rules/23 gate matrix); NEVER the all-workspace gate to "be safe".
3. Confirm the 8 absolute blockers are all clear (typecheck/lint/test/QA/docs/
   coverage≥92%/logging/no-dup-utility).
4. Confirm QA script ran with 0 failures and Docker logs are clean (no
   UnhandledPromiseRejection/FATAL).
5. Confirm `npm run knowledge:verify` and `npm run release:preflight` pass.
6. Confirm commit follows conventional format and `--no-verify` was used only to
   skip the redundant all-workspace hook, never a real failure.

**Blocking checklist**

- [ ] Every recommended reviewer returned `PASS`.
- [ ] Touched-folder gates green (typecheck/lint/test/build).
- [ ] All 8 absolute blockers clear; QA 0 failures; logs clean.
- [ ] `knowledge:verify` + `release:preflight` pass.
- [ ] Conventional commit; no `--no-verify` masking a real failure.

**Evidence** — Cite each reviewer verdict, the gate command outputs, and the
preflight/verify results.

**Verdict** — Shared verdict envelope. `FAIL` if any reviewer failed, any gate
is red, or preflight fails. This gate NEVER waives a blocker and NEVER overrides
`CLAUDE.md` / `rules/00-master-rules.md`.

**Related** — [test-engineer](test-engineer.md),
[infrastructure-reviewer](infrastructure-reviewer.md),
[documentation-curator](documentation-curator.md).
