# ADR-250: An unusable model reply is the platform's cost, and an outage is waited out

- Status: Accepted (2026-12-01)
- Amends: [ADR-237](adr-237-highlight-studio.md) point 4 (money) and the engine's retry rule
- Amended by: [ADR-305](adr-305-highlight-failures-are-named-and-system-limits-never-fail-a-job.md) (a cut-off reply is ours: retried bigger, no strike, not in the user's daily unpaid cap; that cap is a policy setting and never fails a job)
- Extended by: [ADR-255](adr-255-a-failed-judge-is-replaced-not-failed.md) (a pick that cannot answer is replaced; the unusable-reply money rules hold for every replacement)

## Context

A real 98-minute job (2026-11-30) showed two defects.

1. `gemini-3-flash-preview` answered all four judge batches, twice each, with a reply nobody could read, and the
   user paid for all eight. chat settled each call as soon as the provider answered. Only live-service holds the
   reply schema, so it learned the reply was useless after the money had moved. The price screen says "You pay only
   for the work that is done".
2. A pipeline unit had three tries with waits of 10 and 60 seconds (the planned 300 second wait was never reached),
   so a chat-service outage longer than about 80 seconds failed the whole job after all its paid work.

**Why the replies were unusable** (measured on 2026-12-01 against the live model). Chat's internal generate sent
only `max_tokens` to Gemini; `thinking: false` was ignored for every connector but Ollama. `gemini-3-flash-preview`
thinks by default and its hidden thinking shares the output cap: with a 4,096 token cap it spent **3,932 tokens
thinking**, wrote about 160, and stopped with `finish_reason: length` in the middle of the JSON. The earlier
`gemini-2.5-flash-lite` empty replies are a different thing: Gemini itself blocked them
(`finish_reason: content_filter: OTHER`, no message). That is not our request format; they are handled as unusable.

## Decision

### 1. A billed pick is charged by the party that can judge the reply

`POST /internal/chat/generate` takes `settlement: "CALLER"` (surface `HIGHLIGHT_MODELS` only, never with
`platformPaid`). chat runs every check, takes the hold, calls the provider and **charges nothing and counts no
token quota**; it answers the hold and the measured usage. `POST /internal/chat/generate/settle` (service token,
not routed by nginx) then takes `CHARGE` or `RELEASE`. It accepts no amount: auth prices the usage and never
charges more than the hold, and settles one hold once. A failed or cancelled provider hop is released by chat
itself. A hold nobody settles is given back by auth's sweep after 15 minutes.

live-service, in this order: reserve against the job's cap, count the dial in the platform ledger, call chat,
validate; then for a **usable** reply: store it with the pending hold (`highlight_model_calls.pending_settlement`),
tell chat to `CHARGE`, settle the job's reservation. For an **unusable** one (not readable, wrong shape, too few
candidates scored, wrong language, empty, blocked, cut off, cut by the user's balance): book it as the platform's
cost, tell chat to `RELEASE`, count 0 against the job. The one re-ask still happens, and it is free too if it fails.

So the record always exists before any charge. This also closes the old window in which a crash between chat's
charge and live's record made the retry pay twice.

| Crash or loss                        | What happens                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| before the record                    | nothing was charged; the retry reuses the open hold (same request id) or takes a new one             |
| after the record, before the charge  | the retry replays the record and charges the same hold once, without calling the model               |
| after the charge, before live learns | the repeat answers "already settled": nothing moves; the job's cap counts the reserved maximum       |
| chat or auth does not confirm        | the unit is retried (`HIGHLIGHT_BILLING_UNAVAILABLE`); after 15 minutes auth gives the hold back     |
| the reply cannot be stored           | the hold is released and the cost is booked to the platform                                          |
| two replicas ask the same request    | one record; the loser never releases the hold the winner's record names                              |
| an open reservation with no record   | recovery counts **0** (it counted the reserved maximum before): an unrecorded pick was never charged |

### 2. What the platform pays stays in its books and is bounded

Every dial of a billed pick writes a `highlight_provider_costs` row before it is sent (`absorbed:<chat id>#…`, at
the fixed 0.05 USD unknown figure) and removes it once the user paid, or when nothing was dialled. So a crash leaves
the call counted. A call the user did not pay for keeps its row with `absorbed_user_id` (new column) and, when the
reply was unusable, `unusable_reply`. Its cost is the model's published price on the reported tokens, **including
the hidden thinking tokens** (`unreportedOutputTokens`: the provider's total less prompt and completion). A lost,
timed-out or blocked call has an unknown cost (null, counted at 0.05 USD, never zero). Free picks are marked the
same way.

Limits, in `models/constants/highlight-absorbed.constants.ts`:

| Limit                                 | Value                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| One pick, one job: stops being called | 4 more unusable replies than usable ones, or 8 unusable in all                           |
| One user, one UTC day, all jobs       | 1 USD of unpaid calls (deleted jobs included); then no pick of theirs is called that day |
| One chat request id                   | 3 dials the user does not pay for (a request that never reached chat uses none)          |
| Platform day (policy, paid and Free)  | unchanged caps; the rows above count in them, and a spent cap stops the next pick dial   |

The first two are checked before a dial, not reserved, so one job's calls already in flight can pass them by what
it runs at once (at most 10). The caps and the per-request limit are atomic (the existing advisory lock).

The highlight worker's database role cannot write `absorbed_user_id` or `unusable_reply` (the cost guard trigger).

### 3. The cause is fixed in the request

For `HIGHLIGHT_MODELS` calls to the `GEMINI` connector that do not ask to think, chat sends `reasoning_effort`.
Each value was measured, because the models accept different ones:

| Model                        | Sent      | Hidden thinking tokens measured                                        |
| ---------------------------- | --------- | ---------------------------------------------------------------------- |
| 3 Flash (preview), 3.5, 3.6  | `minimal` | 0 (`low` still spent 650 to 930 of a copy call's 1,536 on 3 Flash)     |
| 3.7 and 3.8 Flash, newer 3.x | `low`     | 0 (`minimal` is refused with a 400)                                    |
| 2.5 Pro, 3.1 Pro             | `low`     | about 750 and 350 on a small prompt (a Pro model cannot be turned off) |
| 2.5 Flash                    | `none`    | 0                                                                      |
| Lite models                  | nothing   | 0 by default                                                           |

### 4. An unreachable dependency is waited for

A retry whose code is `HIGHLIGHT_MODEL_UNAVAILABLE`, `HIGHLIGHT_BILLING_UNAVAILABLE` or
`HIGHLIGHT_TRANSCRIPTION_FAILED`, and a thrown network failure or an unreachable worker gateway, gets **8 tries**
with waits of 10, 60 and then five times 300 seconds (about 26 minutes plus jitter). Every other failure keeps 3.
A waiting job releases its lease and its slot. The job deadline (`jobMaxRunHours`) still applies. After the window
the unit fails, the job fails the way it always did, and every open reservation is closed. Waiting moves no money:
fixed charges keep their one ledger key, a request that never reached chat costs nothing and uses up no dial, and
auth gives back any unsettled hold after 15 minutes. The lead pick's clip text now waits for the same window
before the template text stays. Research keeps its three tries and its topic-only fallback (it is optional).

## Alternatives rejected

- **Charge, then refund.** A second money movement with its own failure modes, a token quota that would also need
  reversing, and a ledger the user reads as "charged".
- **chat validates the reply.** chat would need live's schemas (a candidate id list, a language check); a weaker
  copy of the rule would still charge for replies live throws away.
- **live takes the hold itself** (every pick sent `platformPaid`). It would skip chat's plan, quota and token
  accounting.
- **A raised judge token cap.** Hidden thinking has no fixed size, and the user's approved estimate prices the cap.
- **A platform reservation at the call's maximum for billed picks.** Calls the user pays for would fill the
  platform's daily cap while they run.
- **A resume button for a failed job.** The longer window covers the outage seen; resuming a failed job reopens
  retention and charging rules.

## Consequences

- **Deploy chat-service before or with live-service.** An older chat refuses the new `settlement` field with a 400,
  so a new live against an old chat judges nothing (it retries, and charges nothing). An old live against a new chat
  works as before. The migration (`20261201200000_highlight_unusable_reply_money`) is additive.
- A user can now cost the platform money by choosing a model that fails: at most about 1 USD a day, plus what one
  job runs at once.
- The unpaid limits are code constants (safety ceilings, like the platform call ceiling), not policy fields.
- **Not changed, found here:** chat's usage reading ignores Gemini's hidden thinking on every surface, so users are
  not billed for it while Google bills the platform; and live's platform chains (vision and text) price their own
  cost without it. Both need their own decision.
- Reversal: send no `settlement` from live. The new columns can stay.

## Amendment 2026-12-01: hidden thinking in the platform's books, one shared table

> Since 2026-12-31 the user pays for the thinking of an answer
> ([ADR-357](adr-357-the-user-pays-for-thinking-once-on-every-provider.md)). Unusable replies stay ClawAI's cost.

This answers the second half of "Not changed, found here" above. **Billing users for hidden thinking is still not
decided and nothing here does it.**

**Measured** on the live models (Gemini's OpenAI-compatible surface; a 2,171 token clip-text prompt and one frame):

| Model and setting                      | Cap   | Hidden tokens        | Result                  |
| -------------------------------------- | ----- | -------------------- | ----------------------- |
| 3.1 Pro preview, `low` (clip text)     | 1,536 | 1,229 and 1,357      | one of two cut off      |
| 3.1 Pro preview, `low` (clip text)     | 3,584 | 894, 1,217 and 1,260 | three of three finished |
| 2.5 Pro, `low` (clip text)             | 1,536 | 600 and 884          | finished                |
| 3 Flash preview, no setting (frame)    | 400   | 382                  | cut off                 |
| 3 Flash preview, `minimal` (frame)     | 400   | 0                    | finished                |
| 2.5 Flash, no setting / `none` (frame) | 400   | 329 / 0              | cut off / finished      |
| 3.8 Flash, `low` (frame)               | 400   | 175                  | finished                |
| 3.1 Flash Lite, no setting (default)   | 400   | 0                    | finished                |

The usage block is `{prompt_tokens, completion_tokens, total_tokens}` only. A reply that spent everything thinking is
`{"finish_reason":"length","message":{"role":"assistant"}}`: no `content` key.

**Found.** (1) chat's `platformPaid` reply never carried `unreportedOutputTokens`, so every Free pick was recorded
without its thinking, although point 2 above said it was included. Only the caller-settled reply carried it.
(2) Highlight's policy chains priced completion only, and an all-thinking reply failed the schema and counted as
unknown. (3) Live's own text and vision calls recorded **no cost at all** (0), so the daily budget never saw them.

**Decision.**

- One table, `geminiThinkingSetting` and `unreportedOutputTokens` in `@claw/shared-utilities` (`gemini-thinking`),
  used by chat (`HIGHLIGHT_MODELS`) and by both live-service platform clients.
- A Pro model gets 2,048 tokens of room above the answer budget, on the provider's `max_tokens` only. chat's hold,
  the settle usage and the user's token quota stay on the answer budget: a visible answer that runs past it through
  the room is billed and counted at the budget, and the excess joins `unreportedOutputTokens`. Prices, holds and the
  most one call can charge are unchanged. What does change: a clip text that used to be cut off (and was free) can
  now be usable, and is then charged like any usable reply, inside the estimate the user approved. Highlight's
  platform reservation includes the room.
- Platform cost rows price `completion + unreported`. Live prices every billed attempt of its chain at the published
  rate. An Ollama or other reply whose totals add up gets nothing added.

**Rejected.** A higher clip-text cap in `highlight-model-call.constants` (it would raise the estimate the user approves
and the hold). Reading thinking from `completion_tokens_details` (Gemini sends none here). Booking a billed, usable
pick's thinking as an unpaid row (it would count against the user's 1 USD daily unpaid limit and could block their
picks).

**Still open:** the thinking of a billed pick with a usable reply is in no ledger; chat's ordinary surfaces still
ignore it (user billing: owner decision); chat's streamed internal generate does not read it (no Highlight or
platform-paid caller streams).

**Deploy:** chat before or with live. A newer live with an older chat records Free picks without their thinking, as
before, and reserves Pro room chat does not yet send.
