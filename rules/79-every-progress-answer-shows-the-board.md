# 79 — Every progress answer shows the board

**Status:** STRICT, process (owner decisions, 2026-12-24 and 2026-12-30) · **Owner:** tooling ·
**Extends:** [rules/29](29-communication-style.md) (short, plain, English), [rules/77](77-work-lands-in-small-slices.md) (slices) ·
**Runbook:** [`skills/show-the-progress-board.md`](../skills/show-the-progress-board.md)

## Purpose

The owner runs several windows with dozens of agents and wants the same picture from each of them: what exists, how far
each part is, what is stuck. Prose counts ("28 working") do not show that, and every window counted differently.

## Applies to

Every agent, tool and window. A new chat opens with the board (item 9). After that, every status update about work with
two or more parts (agents, slices, tasks or sub-tasks) opens with it. Only a later update about one small task may be one
line. A sub-agent reports to its lead; the window that talks to the owner sends the board.

## Mandatory rules

1. **The board comes first, asked or not.** In every window, each status update about work with two or more parts opens with
   it (owner, repeated 2026-12-24: "must be ruled always in every window"). Draw it with `npm run progress:board -- <board.json>`, in a `text` code
   block. Never draw bars by hand and never type a percentage.
2. **Every task is on it.** Parent, task and sub-task, finished ones included. New work is added to the board file when it
   starts, not when it ends. Rows are real tasks only, never process steps or deploys
   (owner, 2026-12-30).
3. **A bar is a step, and a step has evidence.** Waiting 0, started 10, writing 30, testing 50, checking 70, finished 100. The
   tool reads the step from the agent's report or activity log. A step typed by hand must be one you saw proven. The bar never
   claims time left.
4. **Finished means the part is finished.** Say in the board's note what is still not true of the whole: not combined, not
   tested together, not released. 100% of the parts is not "done"
   ([rules/60](60-qa-evidence-is-mandatory-and-machine-checked.md)).
5. **Plain names.** A row says what the owner gets ("Approval cards"), never an id, a branch or a path.
6. **Groups in chat, everything in the file.** Chat shows the total and the groups, at most about 8 rows. `--out` keeps the
   full tree with every sub-task up to date; send all rows when he asks for them.
7. **Live progress is checked every 30 seconds** while agents work and the owner asked for it: `--watch --every 30`. It
   reports only when something changed. This is the check; item 10 says when the owner gets a board.
8. **Under the board, at most 5 short lines:** what finished, what is blocked, what he must decide. The board replaces the
   list of agents; do not send both.
9. **Every new chat opens with the board, unasked** (owner, 2026-12-30), before anything else, even when there is only one
   task: it is then one row.
10. **While work runs, an updated board is sent every 2 minutes** (owner, 2026-12-30; 1 to 2 minutes), asked or not, also
    when no bar moved; the line under it says what is running. Where the tool has a session timer, set one, and stop it when
    nothing runs.

## Enforcement

- `tools/__tests__/progress-board.test.mjs` proves the drawing: the steps, the averages, that an open part never shows
  100%, and that an old report does not count.
- Whether a reply contains the board, and how often, is behaviour: review checklist. The `SessionStart` hook
  `.claude/hooks/progress-board.mjs` draws the first board (`tools/__tests__/progress-board-hook.test.mjs`); nothing checks the resend.

## Definition of done

- [ ] The chat opened with the board, and a new one followed every 2 minutes while work ran.
- [ ] The board file lists every task and sub-task, with a report or a log for each agent.
- [ ] The reply shows the tool's own output, then at most 5 lines.
- [ ] The note says what is not combined, tested or released yet.
