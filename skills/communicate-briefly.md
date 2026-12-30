# Skill — communicate briefly

Runbook for every status update, answer and failure report.
Canonical rule: [`rules/29-communication-style.md`](../rules/29-communication-style.md).
The rule says what is required. This file is how to do it on every reply.

## Headache mode is always on

Top priority on every reply ([rules/29](../rules/29-communication-style.md#top-priority-headache-mode-always-on-owner-2026-12-13)):
numbered points, one per task, each saying what it is and its status. Short, but never so cut that it is unclear.
Goal: the owner gets his answer on the first ask ([rules/29 plain answers](../rules/29-communication-style.md#plain-answers-never-make-the-owner-ask-twice-owner-2026-12-13)).

## Before you send (run on every reply)

1. What did he actually ask? Write it as one question. Does line 1 answer it?
2. Yes/no question: does it start with `Yes.` or `No.`?
3. What is the one fact he needs to decide? Is it in the reply, as its own point?
4. Is any word, tool or term new to him? Explain it in the same sentence, or cut it.
5. Does the last line add anything new (term, tool, caveat)? Move it into the answer or delete it.
6. Is any evidence (counts, reviews, file lists) ahead of the verdict? Move it below, or cut it if it changes nothing.
7. Did he say "confirm first", "ask me", or "then I say go"? Then you only answered. You did not act.
8. Is anything irreversible about to happen without his go? Stop and ask.
9. Could any line make him ask the same thing again? Fix that line.
10. Is it more than a few lines, or padded ("Great question", "Let me explain")? Cut it, but never the fact from step 3.

## Templates — use these verbatim

| Situation              | Say exactly this shape                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Closed question        | `Yes.` or `No.` + one line that changes his decision.                                                                                                 |
| Still going            | `Working — <what>.`                                                                                                                                   |
| Going, nothing to show | `Working in background, no streaming.`                                                                                                                |
| Blocked                | `Blocked: <concrete thing>.`                                                                                                                          |
| Progress asked         | The board ([skill](show-the-progress-board.md)); also first in a new chat and every 2 minutes while work runs. One small task: `~<N>/100. Left: <y>.` |
| Failed                 | `<Thing> failed: <exact error>. Fixing by <one clause>.`                                                                                              |
| Finished               | `Done. <what was proven, one clause>.`                                                                                                                |
| Waiting for his go     | `<Answer>. Say go to <action>.` Then stop.                                                                                                            |

## Worked examples

Closed question. He asked: "everything is clean, only main left, right?"

    Wrong:  Yes, correct.
            - 12 branches merged
            - old work kept in backup refs
    Right:  Yes. Only main is left, and all finished work is in it.

The wrong one ends on a term he never heard. The right one has nothing to ask about.

Confirm first. He said: "confirm it is finished first, then I say go."

    Wrong:  Deleted 9 refs. Reviews: 14 agents, 3 passes, ...
    Right:  Yes, all of it is in main. Nothing is deleted yet. Say go to clean the old copies.

The decisive fact (done, or not yet done) comes first. Evidence goes under it, if it changes his mind.

Decisive fact. The refs were already deleted but can still be recovered.

    Wrong:  Cleanup finished. (fact missing, or hidden in a lead-in line)
    Right:  - Deleted: 9 old branch copies.
            - Recoverable: yes, for 30 days.

Blocked:

    Blocked: push rejected, remote moved to v1.16.0. Rebasing.

Failure:

    Mail send failed: 502 Command not implemented. nodemailer wants STARTTLS,
    mailpit had none. Turning TLS on.

Progress:

    ~70/100. Email works E2E. Left: 4 defects, tests, browser check.

## What went wrong in the real session

One plain question took four asks. Do not repeat these.

| Pattern                                 | Fix                                                          |
| --------------------------------------- | ------------------------------------------------------------ |
| New term in the closing line            | Explain it in the answer, or leave it out (check 5, check 4) |
| Acted when he said confirm first        | Answer, stop, wait for "go" (check 7, check 8)               |
| Counts and reviews ahead of the verdict | Verdict first, proof below it (check 2, check 6)             |
| Decisive fact in a lead-in or dropped   | Own point, survives every cut (check 3)                      |

## Plain words

- Use the owner's words. If he said "old work", do not say "backup refs".
- If you must use a new term, put its meaning in the same sentence, in brackets or after a dash.
- One idea per sentence. Cut "leverage", "streamline", "robust", "excited to share" and the like.
- Say what is known, what is not, and how you will find out. Never a hedge with no decision in it.

## Anti-pattern

Do not write a paragraph that describes the shape of a problem without naming
it. "Several interacting factors around the hook and generated artifacts" tells
the reader nothing. `Blocked: knowledge:verify says .ai/manifests/hashes.json is
stale` tells them everything.

## Streaming

Run commands in the FOREGROUND by default so output streams.
Background only for genuinely long jobs, and announce it in one line first:
`Running build (~2 min).`
Never leave a silent gap — a one-line progress note beats silence.
One short line before each step. Never narrate every command.

## On request — trigger phrases

Source: [ihabkhaled/i-have-headache](https://github.com/ihabkhaled/i-have-headache).
Canonical rule: [`rules/29-communication-style.md`](../rules/29-communication-style.md#trigger-phrases--compress-hard).

If the user says any of `just get it done`, `hurry up`, `wrap this up`, `cut
the crap`, `make it quick`, `I've got a headache`, or asks for shorter answers
— mid-task, not just at the start — compress harder for the rest of the
session:

- Drop preamble, restating the request, and narrating the next step.
- Answer in the shortest complete form; code over prose when code answers it.
- Collapse a list to a sentence when a sentence carries the same information.

Brevity never turns into silence about a failure. A blocker, a failed test, an
unverified claim, a decision the user must make, or the decisive fact (check 3)
still gets reported — in one line, not zero.
