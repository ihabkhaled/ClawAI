# ADR-325: A coding-agent step carries only what the step needs

- Status: Accepted
- Date: 2026-12-23

## Context

A coding-agent run calls the model once per step and sends the whole context again each time. On 2026-12-23 a request to
write one controller took 12 steps of 55,502 to 75,471 input tokens, about 830,000 in all. The count was right. Two parts
of every step were waste:

- **12,887 tokens of other conversations.** Cross-thread retrieval (ADR-087) may take 15% of the window. In a chat that is
  paid once per question; in a run it is paid again on every step.
- **The tool list, twice.** It was written into the prompt in full and also sent as native tools. For the 17 basic tools
  that is 27,690 bytes of text beside 32,063 bytes of native definitions.

## Decision

- When the request will carry the tools natively, the prompt lists only each tool's name, version, operations and targets
  (3,307 bytes for the same 17). `NativeToolCatalogManager.carriesToolsNatively` decides, with the resolver the request
  builders use, so a provider without native tools, a catalog over its byte budget or a model's tool limit still gets
  the full text.
- Other conversations may add at most `chat.agentOtherChatsMaxTokens` to a step: 1,500 by default, 0 for none. The
  user's own switch still decides whether they are read at all, and other chat surfaces are unchanged.

## Options not taken

- **Never reading other conversations in a run.** A user who turned that on expects the same in the agent as in chat.
- **Dropping the tool list from the prompt altogether.** Some models write the request as text even when they have native
  tools. The names and targets are what makes that request valid.
- **Turning prompt caching on for every Claude model here.** It is an admin switch that changes what every user is billed
  (ADR-153), so it stays the owner's decision.

## Consequences

- An administrator who wants the old behaviour raises the setting to its maximum of 20,000.
- The last step's tokens are shown on the message in the web app, and the extension shows the sum of all steps. Both are
  right and they are different numbers.

## Amendment 2026-12-24: the step keeps the task and more of the run

- **What went wrong.** Since 2026-09-22 the pinned task was computed and then lost, because the gateway read the newest
  20 rows again. After about 9 tool calls the model no longer saw the request and re-read the same files: one file 19
  times in 117 steps.
- **Decision.** The gateway now takes `pinnedMessageId`, so the task is always kept. The window is
  `chat.agentHistoryMessages`: 60 rows by default, 20 to 200 in steps of 10, applied from the next run. Each tool call is
  two rows, so 60 is about 30 steps. When a step must be shortened, tool records are cut before what people wrote.
- **Cost.** A step may be larger, and a higher value costs more on every step. A run needs fewer steps, because the model
  stops repeating work. The token budget of a step is unchanged.

## Amendment 2026-12-29: a tool result is no longer cut to 120 characters

- **What went wrong.** A stored result over 16,384 characters had every long string cut to its first 120. Only the step
  right after the tool saw it whole, so a file or a test log was gone one step later.
- **Decision.** A long string keeps its head and its tail. One stored result is capped by `chat.agentToolResultMaxChars`
  (16,384, the old bound). At read time the context assembler fits all stored results, newest first, into
  `chat.agentToolResultsWindowPercent` (40) of the input room of the answering model, at most
  `chat.agentToolResultsMaxTokens` (40,000). A result that no longer fits keeps its hash, path, status and short ends.
  The fit is in the shared assembler, so a chat turn on an agent thread is bounded the same way.
- **Cost.** A result that is over 16,384 characters now costs up to about 4,100 input tokens on each later step, where it
  cost a few hundred. All stored results together stay within the two settings. When older results are clipped to make
  room, the provider's cached prefix changes from that point, so those tokens are billed uncached for that step.
