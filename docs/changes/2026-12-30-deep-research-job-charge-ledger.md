# Deep research: a hold before every paid call, and a rate-limited page books what it sent

Date: 2026-12-30. Services: research-service, auth-service. A money change: have it reviewed before it lands.

## Before

- Nothing wrote `research_job_charges`. A job's cap was checked against money already booked, so calls in flight
  could pass it together, and a cost known only in memory was lost if the worker stopped.
- A search page that needs several requests and ended in "too many requests" booked nothing, also for the requests
  sent before the one turned away.
- A `WALLET` settlement that named no spent figure would have kept the whole budget.

## Now

- **Every job, today's rules included:** such a page books the requests sent before the rejected one. The owner of
  a bought budget can see a slightly higher spend for it. No adapter in this release ends a multi-request page this way
  (they keep the first answers or send one request), so nothing changes in practice yet.
- **Jobs of a price rule newer than 1 only. This image starts none:** each search request, model call, social round
  and vendor link read is held in one row before it is sent, then settled, released or left unknown. The hold is one
  statement against spent + held + the report reserve. The same call gets the same id, so it is never paid twice.
  An unknown call stays held and is never booked to the owner. A search row nobody priced is not asked.
- The money a job's cap carries is spent + held + reserve. The last two are 0 for every job of today's rules.
- auth-service refuses a `WALLET` CONSUME with no spent figure (`DEEP_RESEARCH_SPEND_MISSING`), before any write.

## Why

A cap that is only checked afterwards is not a cap, and money is booked where it cannot be lost or counted twice.

## Rollback

No migration and no new setting, route or event. The previous image ignores the rows.

## Left open

- Parts of a quote are not stored on a job, so every row is the `BASE` part and there is no cap per part.
- Plain page fetches, academic and free-source rounds and media are not held. They are booked as before.
- No provider offers a lookup by request id, so an unknown call is not asked about later.
- The social round holds all money left. If it throws, or the worker stops during it, the job ends at its cap: hold the
  round's own worst case instead before a newer rule starts.
- A custom provider that keeps page 1 after page 2 failed is booked for both requests.
- The report writer draws on the reserve in a later task. Nothing fills the reserve yet.
