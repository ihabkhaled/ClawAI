# ADR-316: ClawAI is free to use, may not be sold, and shows its copyright everywhere

- Status: Accepted (2026-12-22). Owner decision. **Not reviewed by a lawyer.**
- Rules: [rules/05-frontend-components-and-hooks.md](../../rules/05-frontend-components-and-hooks.md) item 8.
- Files: [LICENSE](../../LICENSE), [NOTICE](../../NOTICE).

## Context

The owner wants anyone to be able to download, clone, self-host and use ClawAI free of charge, but not sell it, and
wants the claw-ai.co copyright visible in the app, including copies hosted on another domain. The repository was
published under the Apache License 2.0 (the README and two `package.json` files said MIT), which allows selling and asks for no
notice in the user interface.

## Decision

1. The licence is the unmodified Apache License 2.0 text, plus the Commons Clause License Condition v1.0 (Licensor
   "ClawAI (claw-ai.co)", Software "ClawAI"), plus one Copyright Notice Condition: every copy and deployment keeps the
   notice and the link to `https://claw-ai.co` visible and unaltered in the user interface. No individual is named.
2. `package.json` says `SEE LICENSE IN LICENSE`.
3. ClawAI is described as **source-available**, never "open source", "MIT" or plain "Apache 2.0": a licence that
   forbids selling does not meet the Open Source Definition.
4. One component, `CopyrightNotice`, is rendered by every layout, header, footer, side navigation, drawer and error
   page. Headers use the compact form (`© claw-ai.co`) on a second line, so no control is pushed at 360px. Account
   emails carry a translated footer; every other server mail gets the English one in the shared SMTP transport. The
   offline and maintenance pages carry it as static HTML.
5. The text and address are constants (`@claw/shared-constants`, `legal.constants.ts`): not a registry setting, not an
   env var, not derived from the deployment's URL. This is an invariant, so rule 76 does not apply.

## Consequences

- Versions released before this change stay under plain Apache 2.0. This cannot be undone.
- The base stays Apache 2.0, so its patent grant and trademark clause carry on. MIT was considered as the base and
  rejected for that reason: the repository was already under Apache 2.0.
- The notice can be deleted from a copy. The licence forbids it; nothing technical prevents it.
- Third-party dependencies, fonts, models and fixtures keep their own licences, and so do the folders that carry
  their own licence file (`skills/akinator/`, the watchdog standalone scaffold).
- The coding agent extension (`apps/claw-coding-agent`) is a separate repository. It takes the same licence
  construction in its own change; its earlier versions stay under plain MIT.
- The terms page says the same in one line, in every language. Printing keeps the notice.
- A guard test, `apps/claw-frontend/src/__tests__/copyright-notice-coverage.test.ts`, fails when a layout, header,
  footer, side navigation, drawer or error page lacks the notice and is not listed with a reason.
