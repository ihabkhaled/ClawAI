# Deep research: pause and top-up, the report paid from the job, option searches (dark)

Date: 2026-12-30. Services: auth-service, research-service, chat-service, web. A money change: have it reviewed before it lands.

## Before

- A job under the new price rule could only stop at its limit; nothing could add money to it.
- The report writer was billed to the person's own AI allowance or credit, outside the job's limit.
- An option could be chosen and capped, but no step spent against it.

## Now

- auth-service adds a top-up to a running job, once per approval key, from the terms frozen at the start.
- research-service pauses a job at its limit and waits for its owner: add money, finish now or cancel, with a deadline.
  A second limit accepted at the start is taken only when the first is used up. Paused time does not shorten the job.
- The report's calls are paid by the job from money set aside at the start. chat-service accepts a one-use grant for each
  call and then takes no credit hold and writes no usage row.
- Extra languages and exhaustive search run real searches on their own price line and stop at their own cap.
- **Nothing is running.** Every service lists rule 1 only and no option is on sale.

## Why

A person must never be charged past what they accepted, must be asked before more is spent, and must not pay twice for the
report.

## Rollback

Additive migrations only. Previous images ignore the new columns. A job of rule 1 behaves as before.

## Left open

Web screens for the pause and the top-up, notices and email, the video and second-review options, the start check that still
asks for the person's AI allowance, compare and lab runs under the new rule, chat-service's price-rule label, and the switch.

This change also left three gaps it did not name: a top-up did not raise the money kept for the report, a job could stay in `EXTENDING` for
ever, and a top-up did not check that the account may still use Deep research. All three, and nine more, are closed by
[the money fixes of 2026-12-31](2026-12-31-deep-research-money-fixes.md).
