# Local test copies, logs and reports

The work computer collects files that are not part of the product: test output, logs, reports and safety copies. This page
says where each kind lives, what it is for and when it may be deleted (REQ-OPS-001, owner answer 2026-12-24).

## Rules

1. Keep them while they may be useful.
2. Never stage or commit them. Never force-add an ignored file (`git add -f`).
3. They are ignored by git, or they sit outside the repository where git cannot see them.
4. A tracked file never holds a secret, an account name, a server detail or a personal path, and never copies one out of
   these folders. Cite a local report by its file name only.
5. A new kind of local output goes into one of the places below. If it needs a new place, add the ignore rule in the same
   change and add it here.

## Who may read them

The owner, and an agent or a script that works for the owner on that computer. The keys and test accounts are read only
by a script that prints no value. Nothing from these folders is pasted into a tracked file, a commit message, a pull
request or an outside service.

## Where they live

| Place                                                                          | Why git does not list it |
| ------------------------------------------------------------------------------ | ------------------------ |
| `.clawai-lab/` in the repository                                               | ignored (`.gitignore`)   |
| `.worktrees/` in the repository                                                | ignored (`.gitignore`)   |
| `.ai/local/`                                                                   | ignored (`.gitignore`)   |
| `coverage/`, `test-results/`, `playwright-report/`, `.playwright-mcp/`, `tmp/` | ignored (`.gitignore`)   |
| any `*.log` file                                                               | ignored (`.gitignore`)   |
| the `claw-slices` folder beside the repository                                 | outside the repository   |

Check a path with `git check-ignore -v <path>`: it prints the rule that ignores it. No output means git would list it.

## Kinds of content

| Kind                                                  | Usual place                                                     | What it is for                                                                      | May be deleted                                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Test accounts and vendor keys                         | `.clawai-lab/`                                                  | signing in for QA and calling providers in tests                                    | not as clean-up; only the owner removes or replaces them                                        |
| Raw security test reports                             | `.clawai-lab/pentest-reports/`                                  | the evidence behind a fix ([rule 74](../../rules/74-pentest-reports-stay-local.md)) | when every finding is fixed and the control is written down                                     |
| Safety copies (files, data, patches, parked work)     | `.clawai-lab/`, `claw-slices`                                   | going back after a risky step, or finishing work that was set aside                 | after the work is on `main` and checked, and nothing in the copy is missing there               |
| Command logs (install, build, commit, push, CI watch) | `claw-slices`, `.worktrees/`, `.clawai-lab/`                    | finding why a step failed                                                           | after that change is released and green                                                         |
| Agent transcripts and run output                      | `.worktrees/`, `claw-slices`                                    | reviewing what an agent did                                                         | after its result is checked                                                                     |
| Audit and agent reports                               | `claw-slices`                                                   | the work list and findings of a batch                                               | when every item is done or written into the repository                                          |
| QA screenshots, recordings and media samples          | `.clawai-lab/`, `claw-slices`, `.playwright-mcp/`               | proof for a QA record and comparing results                                         | after the QA record that names them is merged and the release is accepted                       |
| Research and probe results                            | `.clawai-lab/`                                                  | the measurements behind a decision                                                  | when the decision and its numbers are written in the repository                                 |
| One-off helper scripts and commit message drafts      | `claw-slices`, `.clawai-lab/`                                   | doing one job once                                                                  | after that job; a script worth running again moves to `tools/` or `scripts/` without any secret |
| Caches and generated test output                      | `coverage/`, `test-results/`, `playwright-report/`, lint caches | speeding up or reading the last run                                                 | at any time; the tools make them again                                                          |

## Before deleting

1. Delete by named file or folder, never with `git clean` on the whole repository: it would also remove the keys and test
   accounts above.
2. Look inside a safety copy before removing it.
3. A worktree may hold links into the main folder. Remove the links first
   ([known pitfalls](../../memory/known-pitfalls.md)).
4. If it is not clear that something is still needed, keep it and ask the owner.
