# Deep research: a quote, options and a cap for each option (dark)

Date: 2026-12-30. Services: auth-service, research-service, web. A money change: have it reviewed before it lands.

## Before

- A job under the new price rule could carry option lines, but nothing offered them, nothing checked their price and the
  job's money ledger had one cap for everything.

## Now

- auth-service answers a quote: options on sale, affordable limits and credit. It writes nothing.
- A start with options is refused unless each is on sale at the price shown, and the smallest job still fits on top.
- research-service stores each option's cap and holds every paid call against its own part.
- The start page's limit dialog shows options when the quote offers any.
- **Nothing is offered or running.** No option is implemented, every price setting is 0 and both services list rule 1 only.

## Why

A person must see what an option costs before choosing it, and one part of a job must never spend another part's money.

## Rollback

One additive nullable column and four settings with default 0. The previous image ignores both.

## Left open

The search steps that run an option, the report writer's own money and its reserve, pauses and top-ups, the deploy floor, the
quote in chat and compare, and the switch.
