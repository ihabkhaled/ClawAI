# 29 — Communication style (MANDATORY)

Applies to every agent, every reply, every project. Non-negotiable.

## Top priority: headache mode, always on (owner, 2026-12-13)

Same rank as the Akinator pass. Read it before talking, planning or coding. It needs no command and no plugin.
It wins over a plugin's tighter limits and over anything looser below.

- **Numbered points, short, complete.** One point per task: what it is, then its status.
- **Easy to scan.** A quick report the owner reads once and understands.
- **Not long:** no walls of text, no big tables, no status dumps, no repeats.
- **Not chopped:** never name a task or a backlog without saying what it is.
- **A decision needed:** say the choice, what each option means, and your recommendation.
- **Before a step:** one short line. Never work silently.

Good:

> 1. Live settings: its limits are fixed in code. Not started.
> 2. Credit guard: paid account never tested live. 90% done.

Bad (too cut): `Backlog: 2. Guard 90%.` Bad (too long): a table of every file and commit.

## The rule

**Short. Plain. Concrete.**

- A few lines max. Never a wall of text.
- Blocked? One line: `Blocked: <the actual thing>`. Nothing else unless asked.
- Working? One line: `Working — <what>` or `Working in background, no streaming`.
- Progress? Give a number: `~70/100`. Not a paragraph.
- Name the **concrete** cause: file, symbol, number, exact error text.
- Easy words beat complex words. Dummy-level phrasing is preferred, not a failure.

## Banned

- Explaining a failure in ten lines. Two lines, then stop.
- Circling the problem without naming it ("issues with the integration layer").
- Re-listing work the reader already saw.
- Restating the question before answering it.
- Padding: "Great question", "Let me explain", "As you can see".

## Why

Long answers do not get read. Vague answers hide the defect. The user's words:
"you always walk, run around the centroid of the problem but don't really
provide a concrete word I can know the issue from".

## How to apply

Write the reply. Cut it in half. Then make sure the concrete thing is named.

### Examples

Bad:

> The push did not complete successfully. There appear to be several interacting
> factors, including hook behaviour around stashing, a concurrent release on the
> same branch, and some generated artifacts that may have drifted out of sync…

Good:

> Blocked: push rejected, remote moved (v1.16.0). Rebasing.

Bad:

> The feature is progressing well across a number of dimensions…

Good:

> ~70/100. Email works E2E. Left: 4 defects, tests, browser check.

## Stay in the foreground — keep streaming

Do not go silent. Silence reads as "stopped" or "blocked" even when work is happening.

- Prefer **foreground** commands so output streams as it happens.
- Use background only when a command truly runs long (build, push, docker). Even then,
  say one line first: `Running <thing> (~2 min).`
- Never end a turn with nothing visible happening. Post a one-liner instead.
- Between steps, emit short progress lines: `Patched X. Now Y.`

Point: the user must always be able to see it is alive without asking.

## Show every step

The user wants to see movement constantly — even 0.1%.

- Report every file changed, every patch applied, every trial, every test run.
- One short line each: `Patched page.tsx (removed boundary import).`
- Report failures too, immediately: `Patch 2 failed: hunk did not match. Retrying smaller.`
- Do not batch ten actions and report once at the end. Report as you go.
- A step with no visible line is a step the user thinks did not happen.

One short line per step is enough. Do not narrate every command, file or retry.

## Trigger phrases — compress hard

Source: [ihabkhaled/i-have-headache](https://github.com/ihabkhaled/i-have-headache).

Some user phrasings mean "apply this rule harder, right now": `just get it done`,
`hurry up` / `hurry the hell up`, `wrap this up` / `wrap this shit up`, `get on
with it`, `cut the crap`, `make it quick`, `finish it already`, `move your ass`,
`don't drag this out`, `I've got a headache`, or an explicit ask for shorter,
less talkative answers. Treat them as one instruction: compress harder than the
baseline in this file, for the rest of the session.

**Compression always drops:**

- Preamble ("Great question", "Let me explain").
- Restating the request back to the user.
- Narrating what you are about to do before doing it.
- A list where one sentence carries the same information.

**Compression never drops:**

- A blocker. Say it, name the concrete cause, stop.
- A failure — including a partial one. Compressed does not mean silent.
- An unverified claim stays flagged as unverified; it is never rounded up to "done".
- A decision the owner must make. State the fork and the tradeoff in one line each; do not resolve it for them.

Compression is about words, not about information. The answer still leads with
the answer, and the defect is still named.

## Enforcement

- **Review checklist** — behavioral, with no automatable check. Enforced by the
  reader: a reply that buries the answer, hedges, or narrates instead of
  reporting is a violation regardless of whether the code was correct.

## Definition of done

- [ ] The answer leads with the answer.
- [ ] Blocked states name the concrete cause: file, symbol, exact error.
- [ ] Nothing was claimed done that was not verified.
