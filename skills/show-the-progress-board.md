# Skill — show the progress board

Use it first thing in every new chat, every 2 minutes while work runs, at every status update about work with two or more
parts, and every time the owner asks "progress?".
Rule: [`rules/79-every-progress-answer-shows-the-board.md`](../rules/79-every-progress-answer-shows-the-board.md).

## 1. Write the board file when the work starts

In a new chat this comes before anything else, so that the first reply opens with the board. One task is a one-row board.
If a board file of the work already exists, draw that one.

One JSON file next to the work, outside git (for example the fleet or scratch folder). Paths may be relative to the file.

```json
{
  "title": "36",
  "since": "2026-12-24T13:04:00Z",
  "note": "Not combined or released yet.",
  "tasks": [
    {
      "name": "Approval cards",
      "tasks": [
        { "name": "Card content", "log": "C:/.../agent-1.jsonl", "report": "report/cards.md" },
        { "name": "Card display", "step": "writing", "blocked": "waits for the content" }
      ]
    }
  ]
}
```

| Field             | Meaning                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `tasks`           | Sub-tasks, to any depth. A parent's bar is the average of its parts.                                 |
| `report`          | The file the agent writes last. It exists and is newer than `since`: finished.                       |
| `log`             | The agent's activity log. The furthest step its own tool calls prove.                                |
| `step`            | By hand, for work with no log: `waiting`, `started`, `writing`, `testing`, `checking` or `finished`. |
| `blocked`, `note` | What stops this row; what is not true of the whole yet.                                              |

In Claude Code an agent's log is `~/.claude/projects/<project>/<session>/subagents/agent-<id>.jsonl`. Let the tool read it;
opening it yourself fills your context. An agent sent back to do more needs its old report removed, or `step` set.

## 2. Draw it

```bash
npm run progress:board -- board.json                       # total and groups, for chat
npm run progress:board -- board.json --detail              # every sub-task
npm run progress:board -- board.json --watch --every 30 --out PROGRESS.md
```

`--watch` ends when everything is finished. Run it as a background monitor, so that each change reaches the chat.

## 3. Send it

Every status update about work with two or more parts **opens with the board**, asked or not, in every window
([rules/79](../rules/79-every-progress-answer-shows-the-board.md) item 1). Words come after it.

Paste the output in a `text` block, then at most 5 short lines in English: finished, blocked, his decision.

    14 of 36 finished, 22 left. Not combined or released yet.
    Bars show the step reached, not the time left.

    ALL 36                       ████████░░  80%  14 of 36 finished
      Fixes and safety           ████████░░  85%  3 of 6 finished
      Real-use proof             ███████░░░  70%  2 of 5 finished

## 4. Keep sending it while work runs

Send an updated board every 2 minutes (1 to 2) until nothing runs. If the tool has a session timer, set one when the work
starts and stop it when the work ends. `--watch` prints only on a change, so it does not replace the timer
([rules/79](../rules/79-every-progress-answer-shows-the-board.md) item 10).

## Mistakes to avoid

- Reading a high bar as nearly done. A step says what was reached; checking can still send work back to writing.
- A row called `t08b`. Write "Command-line limits".
- A row for a process step or a deploy. The board lists real tasks only.
- Two rows with the same log: one agent is then counted twice and another is missing.
- Saying "done" at 100% while the parts are not combined, tested together and released.
