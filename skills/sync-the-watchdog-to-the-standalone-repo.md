---
name: sync-the-watchdog-to-the-standalone-repo
summary: Carry a change of apps/claw-security-watchdog to the separate public repository clawai-security-watchdog, copying only what is generic, and prove it with that repository's own tests.
task_keywords:
  [
    watchdog,
    security watchdog,
    standalone repo,
    clawai-security-watchdog,
    public repository,
    watchdog sync,
    known-services,
  ]
applies_to: [apps/claw-security-watchdog]
required_rules: [08-security-rules, 63-docs-move-with-code]
required_context: [ai-context-pack]
affected_workspaces: [apps/claw-security-watchdog]
required_tests:
  [
    the standalone repository's tests for the folder you copied into,
    its type check and lint on the files you changed,
    nothing that names ClawAI is in the copy,
  ]
required_docs: [apps/claw-security-watchdog/CLAUDE.md, docs/04-backend/watchdog-glossary.md]
validation_lane: the hooks (git commit, then git push) gate this change for its type — rules/23 gate matrix
---

# Skill: Sync a watchdog change to the standalone repository

The owner decided on 2026-12-10 that a change to the security watchdog is **not done** until the separate public repository
(`github.com/ihabkhaled/clawai-security-watchdog`, a local clone beside the monorepo) has it too. That repository is public and generic:
any company can use it, so it carries nothing that is private to ClawAI. The scaffold of its first files is in
`apps/claw-security-watchdog/standalone-repo-scaffold/`.

## What maps to what

`apps/claw-security-watchdog/src/<path>` is `src/<path>` in the standalone repository. Most files are the same.

## What is **not** copied

| In the monorepo                                                                       | In the standalone repository                                                                       |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `src/watchers/container/known-services.ts`: the list of ClawAI's own compose services | Empty lists. Users set `WATCHDOG_EXTRA_KNOWN_CONTAINERS` and `WATCHDOG_BACKEND_CONTAINERS` instead |
| Auth from `@claw/shared-types` and `JWT_SECRET`                                       | Its own `WATCHDOG_AUTH_MODE` and `WATCHDOG_JWT_SECRET`; test helpers differ                        |
| Real-looking addresses, hosts, names of our servers or services                       | Documentation addresses (`192.0.2.x`) and neutral names                                            |
| Anything that names ClawAI, `claw-ai.co`, a ClawAI container or a ClawAI path         | Never                                                                                              |

So a spec file may differ in its first lines and its set-up. Copy the **new test blocks**, not the whole file.

## The order

1. Find what changed: `git diff -- apps/claw-security-watchdog` in the monorepo.
2. For each file, `diff` the monorepo's last committed version (`git show HEAD:<path>`) against the standalone file.
   - Same: copy the new file over.
   - Different: apply only your hunk by hand.
   - A file that is ClawAI-only (see the table): skip it, and say so in the report.
3. Search the copy for ClawAI names: `grep -rniE "clawai|claw-ai|claw-" <changed files>`. None is allowed.
4. In the standalone repository, run for the folder you changed:

   ```bash
   npx vitest run src/<folder> --coverage.enabled=false --maxWorkers=2
   npx tsc --noEmit -p tsconfig.json
   npx eslint <changed files>
   npx prettier --check <changed files> CHANGELOG.md
   ```

5. Add a line to its `CHANGELOG.md` (plain words, no ClawAI names).
6. **The lead commits and pushes it**, in the standalone repository, with its own message. An agent that writes the files does not run git there.

## Traps

- The two repositories have different test set-up (token signing, environment names). Do not copy a spec file whole.
- A change that only fixes ClawAI's service list does not belong in the public repository at all.
- Tell the owner which files were copied and which were left out and why.
