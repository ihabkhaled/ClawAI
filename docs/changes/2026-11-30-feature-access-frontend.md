# Features the web app shows only to who can use them

## What changed for you

- Live & Videos, Highlight Studio and creating Threads now follow your role and plan. A plan can show a feature
  with a lock and an upgrade offer, or hide it. **What you already made stays yours** to open, download, unpublish
  and delete. Reading and joining public Threads never changes.
- Plan cards and the usage page show what each plan includes and what you used.
- Privacy-first is offered only when a local model can answer it. In a local-only conversation, Compare and the
  quality judges offer only local models.

## For administrators

- Set each feature per plan (enabled, locked, hidden) and Threads per month and in total, in the plan editor or
  on the Live and Highlight admin pages.
- Live: longest recorded video and sessions at once per plan, plus the fields the editor lacked. A save over a
  newer version is refused and your edits are kept.
- Highlights: the Free daily budget, probes per day, and a YouTube setup screen that waits for the Google keys.
- Look up one user's Live or Highlight usage. Pick custom roles on users (a change signs them out). The role editor
  groups the product features and can copy the User role.
- The model price screen edits the long-prompt tier.

## Also fixed

- The "not in your plan" sentence for a refused Thread start named web research, Judge and Critic. Only the plan's
  Thread allowance (per month and in total) limits creation now, and all 13 locales say so.
- Long permission names no longer overlap in the role editor, and the Live policy version list no longer breaks
  React hydration.

## Where

`apps/claw-frontend` only. Page note: [feature access](../05-frontend/feature-access.md). Needs the auth, chat,
live, routing and threads services of the same release (deploy them first). QA:
[feature-access-frontend](../qa-evidence/2026-11-30-feature-access-frontend.md).

## Not included

The `/billing` plan cards show feature lines only once payment-service forwards `featureAccess` and the Thread
allowance in its plan catalog; its schema drops unknown fields today.
