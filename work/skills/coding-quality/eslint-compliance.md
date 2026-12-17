---
id: eslint-compliance
title: Lint compliance (Oxlint)
category: coding-quality
level: mandatory
applies_to:
  - all
status: active
version: 1.1.0
last_reviewed: 2026-12-17
owners:
  - platform-team
---

# Lint compliance (Oxlint)

## Purpose

Lint in ClawAI is strict by design. Oxlint is the only linter (ADR-310). Zero errors, zero suppressions, fix root causes.

## Strict rules

- **MUST** `npm run lint` → 0 errors. **BLOCKER**.
- **MUST NOT** add `eslint-disable` comments (the comment syntax keeps that name; Oxlint still honours it). Fix the code instead.
- **MUST NOT** bypass lint with `--no-verify`.
- **MUST** run `npm run lint` locally before committing. For changed files only: `node tools/lint/lint-files.mjs <files>`.

## Anti-patterns

- `// eslint-disable-next-line @typescript-eslint/no-explicit-any` to ship an `any`.
- Suppressing a warning instead of investigating.

## Validation checklist

- [ ] `npm run lint` = 0 errors
- [ ] No new `eslint-disable` added
- [ ] Warnings triaged (fix or accept with reason)

## Quality gate

| Check               | Blocker? | Evidence |
| ------------------- | -------- | -------- |
| Lint 0 errors       | yes      | CI       |
| No new suppressions | yes      | Diff     |

## Definition of done

1. Lint clean.
2. No suppressions introduced.

## References

- `CLAUDE.md` — lint rules (Oxlint, enforced across all services)
