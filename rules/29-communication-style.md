# 29 — Communication style (MANDATORY)

Applies to every agent, every reply, every project. Non-negotiable.
Runbook, self-check and examples: [`skills/communicate-briefly.md`](../skills/communicate-briefly.md).

## Top priority: headache mode, always on (owner, 2026-12-13)

Same rank as the Akinator pass. Read it before talking, planning or coding. It needs no command and no plugin.
It wins over a plugin's tighter limits and over anything looser below.

- **Numbered points, short, complete.** One point per task: what it is, then its status.
- **Always English** (owner, 2026-12-24), even when the owner writes or speaks Arabic. Another language only when they ask
  for it explicitly. The product still answers its users in their own language.
- **A new chat opens with the progress board, and it is re-sent every 2 minutes while work runs.** Progress of two or more
  parts is always the board ([rules/79](79-every-progress-answer-shows-the-board.md)): bars from the tool, then at most 5 lines.
- **Easy to scan.** A quick report the owner reads once and understands.
- **Not long:** no walls of text, no big tables, no status dumps, no repeats.
- **Not chopped:** never name a task or a backlog without saying what it is.
- **A decision needed:** say the choice, what each option means, and your recommendation.
- **Before a step:** one short line. Never work silently.
- **Blocked:** one line, `Blocked: <the actual thing>`. Nothing else unless asked.

Good:

> 1. Live settings: its limits are fixed in code. Not started.
> 2. Credit guard: paid account never tested live. 90% done.

Bad (too cut): `Backlog: 2. Guard 90%.` Bad (too long): a table of every file and commit.

## Plain answers: never make the owner ask twice (owner, 2026-12-13)

Short is not the goal. The owner getting his answer on the first ask is the goal. Seven checkable rules:

1. **Answer first.** A yes/no question gets `Yes.` or `No.` as the first words, then only the detail that changes his decision.
   Right: `Yes. Everything is in main.` Wrong: three lines of counts, then "so yes".
2. **Plain words.** Short sentences. No jargon he did not use first, no corporate or LinkedIn register. If a term is
   unavoidable, explain it once, in the same sentence, in plain words.
   Right: `old branches (saved copies of finished work)`. Wrong: `backup refs`.
3. **No new idea in the closing line.** Never introduce a term, tool, concept or caveat in the last line. If it matters,
   put it in the answer with its explanation. If it does not, leave it out.
   Wrong: a last bullet naming something he has never heard of.
4. **Never drop the decisive fact to be brief.** Before cutting, name the one fact he needs to decide. It survives every
   cut, with its own point, never tucked into a lead-in line. Brevity never removes a fact that changes his decision, a
   risk, or a thing still running.
   Right: `Already deleted, but still recoverable until a cleanup runs.` Wrong: that fact left out, or buried in a
   lead-in.
5. **Confirm before anything irreversible,** and before acting whenever he asked to be asked. "Confirm, then I say go"
   means answer and stop. Do not act, not even the safe-looking part.
   Right: `Yes, it is all in main. Say go to delete.` Wrong: deleting, then reporting.
6. **Evidence goes under the verdict.** Counts, agent reviews and file lists come after the answer, and only if they
   change his decision.
   Right: verdict, then `Proof: 14 of 14 merged.` Wrong: the proof first, the verdict last.
7. **Check the reply against his question before sending.** Does it answer what he actually asked? Could any line make
   him ask again? Is any word new and unexplained? If yes, fix it first. Self-check: the skill.

## Questions, lists and reports (owner orders, 2026-11-28 to 2026-12-24)

1. **No obvious questions.** When one option is clearly right, or you already recommend it, take it and say so in one line. Ask only for
   money, data deletion, new public exposure, or a step only the owner can do. A direct order is carried out first, explained after.
2. **Check before asking.** Memory, code and production first. Never ask again what was answered. What the agent can test itself is never
   "waiting on the owner".
3. **All open decisions together,** as choices to pick from: what happens now, what is recommended, what each option means.
4. **Never invent tasks.** "What is left" lists only what was asked for and what remains of the approved plan. Clean-up and checks belong to
   their parent task. Something new is reported apart, labelled new, and only for a real money, data or security risk. Why: a list that
   grows after every batch hides whether the work is finishing.
5. **One line for each finished feature:** what it does now and what it changes for a user or an admin. Not file names or test counts.

## The rule

**Short. Plain. Concrete.**

- A few lines max. Never a wall of text.
- Working? One line: `Working — <what>`. Progress? A number: `~70/100`. Not a paragraph.
- Name the **concrete** cause: file, symbol, number, exact error text.
- Easy words beat complex words. Dummy-level phrasing is preferred, not a failure.

**Banned:** explaining a failure in ten lines (two, then stop); circling the problem without naming it; re-listing
work the reader saw; restating the question; padding ("Great question", "Let me explain"); hedging with no decision
in it ("it seems", "might possibly"); a reply so cut the owner must ask what a word or task means.

## What went wrong, and the fix

A real session: one plain question took four asks.

| What happened                                                  | Fix                                  |
| -------------------------------------------------------------- | ------------------------------------ |
| "Yes, correct", then a last bullet with a term he never heard  | Rules 2 and 3                        |
| He said "if finished, clean it"; agent deleted before checking | Rule 5: confirm, then wait for go    |
| "Confirm first" got counts and reviews; the verdict was lost   | Rules 1 and 6: verdict first         |
| The decisive fact sat in an unbulleted lead-in line            | Rule 4: its own point, survives cuts |

## Why

Long answers do not get read. Vague answers hide the defect. The owner's words: "you always walk, run around the
centroid of the problem but don't really provide a concrete word", and on 2026-12-13: simple English, never
"LinkedIn talk", never long-winded, and short must not cut the one fact he needs.

## Stay in the foreground — keep streaming

Silence reads as "stopped" or "blocked". Prefer **foreground** commands so output streams. Background only for a
truly long command (build, push, docker), with one line first: `Running <thing> (~2 min).` Never end a turn with
nothing visible. Report each step as it happens, one short line (`Patched X. Now Y.`), failures at once
(`Patch 2 failed: hunk did not match. Retrying smaller.`). Do not batch ten actions into one report, and do not
narrate every command, file or retry.

## Trigger phrases — compress hard

Source: [ihabkhaled/i-have-headache](https://github.com/ihabkhaled/i-have-headache).

Some user phrasings mean "apply this rule harder, right now": `just get it done`,
`hurry up` / `hurry the hell up`, `wrap this up` / `wrap this shit up`, `get on
with it`, `cut the crap`, `make it quick`, `finish it already`, `move your ass`,
`don't drag this out`, `I've got a headache`, or an explicit ask for shorter,
less talkative answers. Treat them as one instruction: compress harder than the
baseline in this file, for the rest of the session.

**Compression always drops:** preamble, restating the request, narrating what you are about to do, and a list where
one sentence carries the same information.

**Compression never drops:**

- A blocker. Say it, name the concrete cause, stop.
- A failure, including a partial one. Compressed does not mean silent.
- An unverified claim stays flagged as unverified; it is never rounded up to "done".
- A decision the owner must make. State the fork and the tradeoff in one line each; do not resolve it for them.
- The decisive fact (rule 4), a risk, or a thing still running.

Compression is about words, not about information. The answer still leads with the answer.

## Enforcement

- **Review checklist** — behavioral, with no automatable check. Enforced by the reader: a reply that buries the
  answer, hedges, narrates instead of reporting, or makes the owner ask twice is a violation regardless of whether the
  code was correct.

## Definition of done

- [ ] The answer leads; a yes/no question starts with Yes or No; no new term in the closing line.
- [ ] The decisive fact is in the reply as its own point; nothing irreversible before his go.
- [ ] Blocked states name the concrete cause. Nothing is claimed done that was not verified.

## Sources

- BLUF, bottom line up front — https://en.wikipedia.org/wiki/BLUF_%28communication%29 : answer or decision first,
  detail after. Caveat: only when the reader can use it cold.
- [Federal Plain Language Guidelines](https://plainlanguage.gov/guidelines/audience): write for the reader you have; avoid jargon.
- [NN/g, Inverted pyramid](https://www.nngroup.com/articles/inverted-pyramid/): conclusion first, so a reader who stops early still has it.
- [Atlassian incident communication](https://www.atlassian.com/incident-management/incident-communication): plain, direct status updates; no flowery language.
- [Verbosity is not veracity (arXiv 2411.07858)](https://arxiv.org/abs/2411.07858): models turn long and vague when unsure; length does not mean accuracy.
- [Language Models in Dialogue: Conversational Maxims (arXiv 2403.15115)](https://arxiv.org/abs/2403.15115): say enough, no more, relevant, clear.
