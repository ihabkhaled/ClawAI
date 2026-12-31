# Billing Threat Model

What an attacker would try against the payment path, and what stops them.

> **The one invariant.** A paid entitlement can exist only after a _verified
> payment_ or an _audited admin grant_. No client input, no redirect parameter,
> and no unverified webhook may move a user onto a paid plan.

---

## Bought credit past a token window (2026-12-25)

Threat: a free run past the window through a call that costs no credit, or a long run that keeps going after the
bought credit is spent. Held by: the bought-only hold at auth, refusal of an unpriced model, the local model check
at `reserveCredit`, the windows kept for platform-paid Highlight calls (the job hold never lifts the day or the money limit, and the meter drops the flag
even when the user moves to a paid plan mid-job), and a fresh check at every new step. Accepted:
the rest of one answer may use plan credit (see plan-allowances).

## 1. Trust boundaries

| Boundary               | Trusted?             | Why                                                                                  |
| ---------------------- | -------------------- | ------------------------------------------------------------------------------------ |
| Browser → API          | **No**               | Every price, plan id, currency and user id is re-resolved server-side                |
| Gateway → webhook      | **No**               | Authenticity comes from signature/HMAC verification, never from the URL being secret |
| Gateway → API response | **No**               | Validated with Zod before it becomes business state                                  |
| payment-service → auth | Yes, _authenticated_ | Producer identity is checked on every entitlement event                              |
| auth-service → payment | Yes, _authenticated_ | Shared service token, constant-time comparison, bounded Zod response, user-id match  |
| Redirect / return page | **No**               | Display-only. A browser can be told anything                                         |

The redirect boundary is the one people get wrong. A user who reaches
`/checkout/success` has proved nothing — they may have edited the URL. The only
evidence that counts is a server-side capture read or a verified webhook.

---

## 2. Attacks and controls

### Deep research options (2026-12-30, not switched on)

- **Attack:** start a job with an option at a made-up or older, cheaper price, or one nobody sells. **Control:** auth-service compares
  every chosen option with what is on sale at that moment and refuses before anything is taken; the margin and caps come from the
  terms it freezes, never from the request.
- **Attack:** buy a cheap option and let it (or the job) spend money given to another part. **Control:** research-service holds each
  call under the job's row lock against its own line's cap, and the job's own work stops at the maximum less the options' money.
- **Residual:** no option can be bought today (none is implemented); the quote has no rate limit of its own beyond the edge's.

### Topping up a running Deep research job (2026-12-30, not switched on)

- **Attack:** repeat, double-click or replay an approval to be charged twice, or use it for another amount, pause, job or person.
  **Control:** the key is unique per job and attempt and bound to the pause, the amount and the total; other figures are refused, equal ones
  get the stored answer; only the call that wrote the row can charge.
- **Attack:** approve as the job ends, or stop the service in the middle, to get work free or to lose the money. **Control:** a top-up
  joins only a job found running under its row lock, which every settlement also writes; otherwise its charge goes back. One left
  undecided is closed at the settlement from what the ledger shows.
- **Attack:** pass the daily limit with top-ups, or with starts and top-ups at once. **Control:** both count under one per-user lock, and a
  top-up counts from before its charge, on its own day.
- **Attack:** top up from a suspended account or a plan without Deep research, or with a dust or a huge amount. **Control:** the account and
  the plan are read again for every top-up; an admin-set least amount and the largest budget of a start bound it, the second limit too.
- **Attack:** none needed: a charge that stalls can land after its refusal and after the job was closed. **Control:** a sweep looks at every
  refused top-up once no hold can be open any more, and gives such a charge back, once.
- **Residual:** a hold left open by a crash inside the charge returns only when the credit sweeper frees it; the job stays owed until then.

### Price and plan tampering

| Attack                          | Control                                                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Post a cheaper `amount`         | Amount never comes from the request; it is read from the immutable `PlanPriceVersion` bound to the session |
| Substitute another `planId`     | Plan is resolved server-side and pinned to the session at creation                                         |
| Swap `currency` to a weaker one | Currency is compared exactly at verification; a mismatch is a refusal                                      |
| Replay an old, cheaper price    | Prices are versioned and the session stores the version id, not the number                                 |

Model price book (2026-11-30):

| Attack or failure                                                          | Control                                                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A blank rate in a publish call becomes 0, so a model or token kind is free | No numeric coercion: only a number or digit string is a rate; free is written `0`    |
| An administrator saves another model's stand-in price as this model's      | The form never fills stand-in rates in, and needs both rates typed                   |
| A dear new model (text or media) is open to lower plans                    | A first price sets the class by admin lines; never below its alias row (ADR-344)     |
| An image model priced at its text output rate                              | A listing price is refused for media model ids, so the model stays unpriced, refused |

### Payment forgery

| Attack                                   | Control                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Forge a webhook                          | PayPal: signature verified via the gateway's verify API. Paymob: HMAC-SHA512 over the fixed field order, compared in **constant time**  |
| Replay a real webhook                    | Unique `(gateway, providerEventId)`; a duplicate is recorded and ignored                                                                |
| Claim success from the redirect          | Redirects are display-only; entitlement requires a verified capture                                                                     |
| Pay for session A, claim session B       | `custom_id` / `merchant_order_id` must match the session being completed                                                                |
| Pay a valid amount in the wrong currency | Currency checked independently of amount                                                                                                |
| Pay, then charge back                    | `CHARGEBACK` is terminal; entitlement is revoked immediately                                                                            |
| Race partial refunds above the capture   | A committed `PENDING` reservation reduces the balance; a DB trigger locks the charge and rejects an aggregate above the captured amount |
| Use a partial refund to revoke service   | Partial refunds are audit-only for entitlement; only cumulative full refund or chargeback revokes paid access                           |
| Pay, then refund, keep access            | Reversal flags (`is_refunded`, `is_voided`, `error_occured`) are checked — `success: true` alone is never sufficient                    |

### Concurrency and idempotency

| Attack                             | Control                                                                                                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Double-submit checkout             | Idempotency key scoped `(user, key)`; the replay returns the original session                                                                                                                                                                          |
| Race two upgrades                  | Conditional update on the quote's status — exactly one confirm wins                                                                                                                                                                                    |
| Race two subscriptions             | Refused before an order and before PayPal capture; `unique_active_key` — the **database** rejects a second row; a capture that gets through (Paymob) is recorded and compensated, with a bounded, visible retry; no write leaves a `COMPLETED` session |
| Refund bought credit already spent | A hand top-up refund is capped at the unspent bought credit, one per user at a time; no balance answer means no refund.                                                                                                                                |
| Retry a capture after a timeout    | Captures are never retried; the order is read back instead                                                                                                                                                                                             |
| Redeliver an entitlement event     | `createMany({skipDuplicates})` on the inbox's unique `eventId`                                                                                                                                                                                         |
| Deliver events out of order        | `effectiveAt` comparison — a stale event is skipped, never applied                                                                                                                                                                                     |
| Replay entitlement reconcile       | Durable inbox claim; only one failed-event retry claimant can proceed                                                                                                                                                                                  |
| Retry an ambiguous refund          | The local reservation is returned for the same operator key; the gateway is not called again                                                                                                                                                           |

### Internal endpoint abuse

| Attack                                        | Control                                                                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| Call internal status routes from the internet | No `/api/v1/internal/payments` nginx location; regression test enforces absence    |
| Present a user JWT as service authority       | Guard accepts only the exact `Service` scheme and shared inter-service token       |
| Time token guesses                            | Equal-length tokens are compared with `timingSafeEqual`                            |
| Return another user's entitlement             | Auth validates the bounded response and requires its `userId` to match the request |
| Leak provider or tenant internals on lookup   | Responses are allowlisted projections; unknown ids share one generic 404           |

### Administrative billing abuse

| Attack                                      | Control                                                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reach billing controls through a copied URL | Auth-service and payment-service enforce `ADMIN_PLANS_MANAGE`; hidden navigation is not authorization                                                                   |
| Rewrite an old price                        | Append-only `PlanPriceVersion`; database and service contracts reject mutation                                                                                          |
| Drop a model rate by leaving it out         | A model price publish copies every unmentioned rate and the cost class from the replaced version; only an explicit `null` clears a rate (routing-service, 2026-11-29)   |
| Mistyped or malicious term discount         | Bounded 0-9000 bps by a DB CHECK and the DTO; needs `ADMIN_PLANS_MANAGE`; only NEW checkouts see it (existing subscriptions keep their version, history is append-only) |
| Infer or corrupt margin with float math     | Revenue and provider cost aggregate in integer microUSD; mixed currencies are rejected                                                                                  |
| Read another service's billing database     | Dashboard uses signed, bounded internal projections; no cross-database query                                                                                            |
| Run reconciliation on every replica         | Redis owner-token lock plus bounded, idempotent, resumable work                                                                                                         |
| Delete a lock acquired by another owner     | Atomic Lua compare-and-delete; token is never logged or shown in a runbook                                                                                              |

### Quota and cost abuse

| Attack                                                | Control                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Race the last quota slot                              | All windows checked and incremented in **one Lua script**                                                                                                                                                                                                                                                                                                                   |
| Farm free lifetime trials                             | Durable `FeatureUsageRecord` keyed to the user, not the browser                                                                                                                                                                                                                                                                                                             |
| Drive unbounded provider spend                        | Two limits, the first reached refuses (REQ-QUOTA-001): the token windows, and the plan's monthly provider-cost ceiling checked against settled cost that was not paid from the user's credit. auth publishes `quota.providerCostReached`, refuses a coding-agent start and a long job's token hold; the chat path refuses on that flag. See "The monthly money limit" below |
| Exploit an unpriced model                             | An unpriced model is **unsafe**, not free — reservations fail closed                                                                                                                                                                                                                                                                                                        |
| Free transcription through the read endpoint          | `POST /files/transcribe-text` reserves, finalizes on measured units and releases on failure under `PaygSurface.TRANSCRIPTION_READ` (ADR-216); never free-allowance eligible; every 400/401/413/422 refuses before any hold. Not counted against token windows (chat tokens). Not run live; no per-endpoint ffmpeg concurrency limit                                         |
| Be moved to an included model against the user's wish | `User.creditFallbackMode = STOP` ends the turn with the original 402; no credit moves either way (ADR-161 amendment, 2026-11-02). In AUTO, `STOP` also refuses a paid pick that would reach purchased credit, and `ASK` / `FALLBACK` set it aside for an included model first (ADR-161 amendment, 2026-12-12). A provider outage still falls to a substitute                |
| Double-release to gain quota                          | Release clamps at zero                                                                                                                                                                                                                                                                                                                                                      |
| Rollover abuse across periods                         | `EXISTS` guard: a rolled-over window is not charged or credited                                                                                                                                                                                                                                                                                                             |

**The monthly money limit (2026-12-24).** It is a check, not a reservation, so the limits of it are:

- A picture, clip, voice, transcription or router call counts at its expected cost from the moment it is admitted, so a
  burst of them stops at the ceiling, and one that is never settled keeps counting (a lost settlement is not a free call;
  the user may be stopped early by at most that expected cost). Only calls admitted in the same instant can pass together.
- Text answers that run at the same time are not in the sum yet. A burst can pass the ceiling by the cost of the calls in
  flight; the next call is refused. Token windows and the per-call limits (ADR-197) still bound each call.
- A call with no usable price adds no money (its tokens still count), so an unpriced model is bounded by tokens only.
- A failed usage read refuses the request (the entitlements read fails), as a token window read does.
- The user's own usage breakdown shows the tokens of a platform-paid call, never its cost.
- The ceiling and the spent amount stay inside auth-service. Only a yes/no leaves it, and the refusal names no figure.
- A direct retry or a reading that skips the chat send gate is checked at the credit hold itself
  (`POST internal/credit/reserve`, only for calls that take no hold). Fixed-price holds read the limit only for a user charged credit.
- The sum holds only what the platform paid. With credit billing off (the default and today's state) that is every priced
  call, text and media; no user is charged credit (pilot users excepted, below). With it on, a credit-paid call is bounded by the wallet and is not in
  the sum; free credit-connector requests are. Turning it on mid-month keeps earlier rows and counts nothing twice.
- A media or router call records its cost at the credit reserve and finalize (a zero-money `is_payg = false` row).
  A settlement with the price lookup down, or with no measured amount, records the expected cost, never 0.
- Open: a platform-paid call with no credit hold counts only when its caller records it (`POST
internal/credit/platform-cost`, below). Also unpriced media, a call admitted while the price lookup is down, and a text answer whose usage row could not be written do not raise the sum. Token windows and per-call limits still bound them.
- A credit-paid call whose credit-hold check fails at settlement keeps a second, platform-side row, so it counts once
  against the ceiling (it errs toward refusing).
- A long job checks the money limit when it takes its token hold (`POST internal/quota/reserve`), not again while it
  runs.

**Bought credit past the limit (2026-12-24).** Every call past the limit, also on a connector billed in credit, is held on the
`PURCHASED` bucket only: the plan grant and the free requests are plan money.

- The same atomic Redis step as every credit hold orders parallel requests, so together they cannot hold more than was
  bought; a repeated request id reuses its hold.
- A held call is credit-paid, so it is not counted in the platform sum and is not charged twice.
- A wallet read that fails, or credit billing switched off, unlocks nothing.
- A model with no published price cannot be charged: Ollama cloud goes on uncharged (owner decision: unknown is never
  refused), so a user with any bought credit can use such a model without limit of money. The token windows still bound it.
- A long job's token hold keeps the money limit also for a user with bought credit: its calls are paid by the
  platform, so no credit holds or settles them. A hold already taken is answered again, so a running call finishes.
- Ollama cloud arrives as `OLLAMA` (chat) and `OLLAMA_CLOUD` (router). Both names get one treatment at the hold, the
  settlement, the limit and the price lookup; a model the published list does not name is unknown under either name, never
  priced at another model's rate. `LOCAL` and `LLAMACPP` are free and never refused at the credit hold. The chat send gate
  is for the whole plan: past the limit it stops local models too, as a used-up token window does.
- A hold taken on bought credit alone is settled on bought credit, also when it is settled late. Fixed-price holds past
  the limit are taken on bought credit only.
- A hold is checked again after it is taken: when another call was settled between the wallet read and the atomic step,
  and the new hold no longer fits, it is released at once and refused. The extra step is one comparison of the wallet the
  step already returns. If the process stops before the release, the sweeper gives the hold back; if a retry of the same
  request was already using the undone hold, its settle is still charged, once.

**Cost that took no credit hold, vendor tool fees and the pilot list (2026-12-25).**

- `POST internal/credit/platform-cost` (service token) writes one platform-cost row. It moves no credit and is never
  refused for the limit, because the money is spent. The request id is unique in the database, so a repeated or parallel
  report counts once. A known id that comes back with another user or amount is refused (409), so a caller fault cannot
  lose a cost silently; an unknown user is refused (404). The month comes from `occurredAt`; older than the previous month or later
  than the current one is refused. One report is capped at $1,000. The route trusts its caller for user and amount, as
  every internal credit route does.
- `POST internal/credit/may-start` (service token) is a check, not a reservation: work started in the same instant can
  pass together. The expected cost never refuses a user who has room left: it is a guess, so one job can pass the limit
  by its own cost. With credit charging on for the user, bought credit that covers the expected cost lets it start; the
  platform-cost row does not take that credit, so a surface that only records cost is bounded by the check alone.
- A vendor tool fee (`toolCostMicroUsd` on reserve and finalize) is money in the hold and in the money limit, never
  tokens. It is charged without margin, never above the hold, and counts only when the caller sends it. Every expected
  fee goes on reserve; on finalize one fee is sent once, as the tool cost or through `searchCalls`/`codeRuns`, because
  auth-service cannot tell that both name the same fee. When a price is unknown at settlement the hold stands in for the
  whole cost and the fee is not added again. A free request's admission does not count the fee; its settlement does.
- With charging off, a fixed-price unit (Live, Highlight, Deep research) is not refused at the money limit: it can belong
  to a running job, and nobody is charged for it. The start of such a job is the place to ask `may-start`.
- The pilot list (`payg.credit.pilot_user_ids`) turns credit charging on for the listed user ids while the main switch
  is off. It is written through the audited system-settings route, accepts only a comma separated list of ids, is empty
  by default, and never changes the main switch.

**The monthly grant is given once (2026-12-24).** The wallet was read, then the period was started without checking it
again, so a period could be started more than once.

- The start of a period now locks the wallet row inside its transaction and goes on only while the period, the grant
  balance, the period's grant and the lifetime grant are still what the decision was based on. A loser writes nothing,
  reads the wallet again and decides again (five tries), then answers with the wallet as it stands, never an error.
- It covers a new month, a first grant and a downgrade, and the scheduler racing a request. A top-up, a hold or a spend
  landing in between is kept, and only the unused part expires. The renewal event is published by the winner only.
- A wallet never goes back to an earlier month, so one server with a slow clock cannot start a finished month again.
- No unique key on wallet and month: a downgrade month rightly has two grant rows. Grants doubled before the fix are not
  corrected by it. Open: a downgrade while a grant hold is open can leave the grant bucket below zero at settlement.

### Data exposure

| Attack                                  | Control                                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read another user's invoices            | Owner resolved from the JWT; user id never accepted from the client                                                                                                                                                                                                                             |
| Rewrite an issued invoice               | PostgreSQL triggers reject header/line mutation; refunds may only increase a bounded total with the matching status                                                                                                                                                                             |
| Leak a token or internal id in a PDF    | Renderer accepts a customer-safe projection with no id, provider reference, token or card field                                                                                                                                                                                                 |
| Turn an attachment into SSRF/LFI        | Shared SMTP adapter accepts in-memory bytes and disables URL/file attachment access                                                                                                                                                                                                             |
| Lose an invoice during SMTP outage      | Delivery intent commits with the invoice and retries under an owner-safe scheduled job; owned download remains available                                                                                                                                                                        |
| Harvest card data from logs             | No PAN/CVV ever enters the system; response bodies are never logged                                                                                                                                                                                                                             |
| Learn margins from an error             | Provider RATE CARD is internal; error payloads carry stable codes plus the user's own balance only (narrowed by ADR-078)                                                                                                                                                                        |
| Read the rate cards as a signed-in user | `GET router-models/costs`, `GET router-models/costs/:provider/:model`, `POST costs/estimate` and `POST costs/price` were open to any user; now `@Roles(ADMIN)` + `ADMIN_MODELS_MANAGE` (2026-11-02). Users get the cost band only, via the service-token classes route. Live 403 not yet proved |
| Steal a vaulted token                   | AES-256-GCM with AAD bound to `userId\|gateway\|paymentMethodId`, key-versioned                                                                                                                                                                                                                 |
| Extract secrets from a gateway error    | Failures log status codes, never provider bodies                                                                                                                                                                                                                                                |
| Absorb the prompt-cache write premium   | Hold sized at the write rate when a call asks to cache (settlement is capped at the hold); write billed only from a published rate, else as input; switch default OFF ([ADR-153](../13-adr/adr-153-anthropic-prompt-caching-with-cache-write-billing.md))                                       |

> **Narrowed by [ADR-078](../13-adr/adr-078-payg-connector-credit.md)
> (2026-08-29).** "Cost ceilings are internal" no longer holds: the per-plan
> monthly ceiling IS the user's connector-credit allowance and is shown on the
> pricing page, the plan page and the billing page. A user learning their own
> allowance learns nothing about margin.
>
> What must still never leave the server: per-model provider rates, the
> price-to-credit ratio on a top-up package, and any figure from which either
> could be derived. A 402 body carries `errorCode`, `availableMicroUsd` and
> `requiredMicroUsd` — the user's own numbers — and never a rate.
> Enforced by [rule 37](../../rules/37-payg-credit-integrity.md) rule 8.

### Settled cost in runtime events (F108)

| Attack                                                      | Control                                                                                                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A subscriber learns per-call provider cost and margin       | The finalize reply carries `settledCostMicroUsd` only for `billingMode === 'PAYG'`; `SUBSCRIPTION` and `UNKNOWN` replies have no such key. `PaygMeter` re-checks and drops it otherwise.         |
| A mis-classified user is shown a cost                       | The classifier positively names only `FREE_DEFAULT` (non-trial) as PAYG. Trials, admin grants, promotions, migrations, no assignment, administrators and failed lookups are `UNKNOWN` (no cost). |
| Derive the rate card from many events                       | A PAYG user is charged that exact number per call, so the per-call price is theirs; the event carries no model, provider, token split or rate.                                                   |
| Replay finalize to re-read a cost                           | A replay or unknown reservation answers `settled: false` with no cost and does no billing-mode lookup.                                                                                           |
| Show more than was charged                                  | The figure is `chargedMicroUsd` (capped at the hold), never the priced `actualCostMicroUsd`.                                                                                                     |
| Float or oversized amounts corrupt a total                  | Integer micro-USD only; a charge above `Number.MAX_SAFE_INTEGER` is withheld, not rounded. Zero is kept as `0` and tested with `!== undefined`.                                                  |
| A new auth or client version silently widens the disclosure | Both ends fail closed: an unrecognised mode or malformed body can only remove the cost.                                                                                                          |

**Residual (pre-existing, not introduced by F108).** `GET /credit/me/ledger` already returns each
metered call's debit with provider and model to every user, subscribers included. The runtime
event does not add a door; it also does not close that one.

### Highlight Studio (work package 4, 2026-11-29; tests only, not run live)

| Attack or failure                                    | Control                                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A retried unit is charged twice                      | auth reuses only an open hold, so live-service reads its unique ledger key before a hold and writes the row before finalize. A picked call is stored under its request id and replayed without calling chat                                                                                 |
| Parallel units spend past the approved maximum       | One persisted row per reservation, checked and inserted under a lock on the job row: `charged + open + next <= approved`. An undisclosed cost counts at the reserved maximum, which is never below chat's hold                                                                              |
| A crashed worker forgets a paid call                 | The open row survives. Recovery counts a model call's record, else its maximum; a fixed unit with no ledger row was never charged, so its hold is released                                                                                                                                  |
| A stale worker charges after losing its lease        | The ledger write re-checks the job's lease generation under the same lock                                                                                                                                                                                                                   |
| A caller names its own price for a model             | `HIGHLIGHT_MODELS` is not fixed-price: `fixedCostMicroUsd` there is a 400                                                                                                                                                                                                                   |
| A pick outside the plan, or priced by a stand-in     | chat checks every call (plan, compare access, cost class, exposure, quota, own published price, vision), whatever the caller checked                                                                                                                                                        |
| Unpaid images (hold sized on text only)              | Each image is held as 2,000 prompt tokens                                                                                                                                                                                                                                                   |
| Anonymous callers make chat buffer a large body      | The 6 MiB parser is mounted on one path and verifies the service token itself; everything else stays at 1 MiB                                                                                                                                                                               |
| Platform-paid vision runs without bound              | The policy's daily budget; a call of unknown cost counts 50,000 micro-USD, never zero                                                                                                                                                                                                       |
| Free accounts farm platform-paid judges              | 1 job a month, 3 a day, 15 min, 3 clips, 3 picks, re-admitted per call, 3 dials per request id, the daily budget. Residual: the budget is shared with paid jobs; speech and search are not stopped by it                                                                                    |
| A paid job is billed to the platform                 | The payer is the job's stored plan, read in the API role; the worker's database role cannot change it                                                                                                                                                                                       |
| A job total reveals a margin to a subscriber         | Only the sum of the user's own ledger debits for their own job, which their credit history already lists; no rate, priced cost or provider leaves auth                                                                                                                                      |
| A platform step is charged twice, or above the quote | One key `hlx:<code>:<request id>`: the ledger row is unique, a repeat charges 0. One call is capped at its quoted maximum, a step's charges at its estimate line (summed under the job-row lock), the reservation is checked against the approved maximum before the call is sent (ADR-303) |
| A failed or unusable platform call is billed         | Charged only for a usable reply with a known cost; otherwise the hold is released and no ledger row is written, so the key stays free. A worker cannot open a `hlx:` key (not a shape the worker gateway accepts for a fixed charge)                                                        |
| A Free account is billed for platform steps          | Not charged and not quoted (`isHighlightPlatformPaidPlan`); the platform pays within its budgets as before. A zero-clip job is refunded these charges with its picks (reservation-key snapshot, ADR-280)                                                                                    |
| Our price outage is billed as the user's pause       | 402 `PAYG_PRICING_UNAVAILABLE` / `PAYG_MODEL_UNPRICED` retry or refuse; they never pause a job                                                                                                                                                                                              |

**Residual.** A hold auth reclaimed before finalize leaves a unit in the ledger that was never collected (logged as an
error; no reconciler). A crash between chat's answer and live's record pays the provider twice on retry (the user's cap
counts both). Platform budget checks of parallel calls can overshoot by the calls in flight. A provider that bills more
tokens per image than 2,000 is capped at the hold, so the platform absorbs the rest. auth's two-step finalize (usage row,
then wallet) is not atomic (pre-existing). Refunds are a manual admin credit.

### Routing labs on cloud models (2026-11-29; tests only, not run live)

| Attack or failure                                          | Control                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name a dear model in `models[]`, a custom stage or a judge | Every named connector model passes plan, cost class, compare or judge access, exposure at entry and again at the chokepoint (plus its own published price in the seven newly opened labs). Before this, `models[]` and custom stages reached connectors unchecked |
| Pick a model priced only by a stand-in rate                | Seven newly opened labs: 402 `PAYG_MODEL_UNPRICED` before any hold. Compare, Consensus, Escalation and the chat judge bill it as before (open: owner decision)                                                                                                    |
| Parallel lanes each spend the whole token quota            | The chokepoint counts the user's lab calls in flight on the replica and caps each call's output to what is left                                                                                                                                                   |
| One run fans out without end (long files, continuations)   | 500 calls and 2,000,000 tokens a run; every call also holds its own PAYG credit                                                                                                                                                                                   |
| Stop a run that keeps calling models                       | No further model is called once the thread's Stop key is aborted                                                                                                                                                                                                  |
| A failed or refused call keeps credit                      | Released at the chokepoint, including a Compare lane hold refused at admission                                                                                                                                                                                    |
| Provider URL or body stored in a lab row or stream         | `userFacingErrorText` on every lab failure path                                                                                                                                                                                                                   |

**Residual.** The in-flight quota count is per replica, and token quota has no durable reservation (chat has none
either). A buffered call already sent when Stop is pressed is billed. A re-submitted lab request is a new,
separately billed run.

### One meter for web and agent (2026-11-30; `scripts/qa/live-shared-meter.mjs`)

| Attack or failure                                      | Control                                                                                                                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the coding agent after the web is refused          | The same window and ceiling gate before every agent call; the start admission refuses a used-up window; the daily message limit insert is the web's                                            |
| One long run passes a window                           | Each call is gated with its whole prompt and its output clamped; the next turn waits for the previous record                                                                                   |
| Pick AUTO to reach a model outside the plan            | Auth admits AUTO only for a caller that routes with the plan; routing gets the plan; chat checks the routed pick before the call                                                               |
| Send the plan-routing header yourself                  | It reaches only the service-token admission route, which the edge does not publish; chat builds its own headers; a named model is judged as before (live: 403)                                 |
| Hide a call from statistics by naming another hold     | `settledReservationIds` is accepted only on the service-token route and skips the row only for a FINALIZED hold of the same user; counters and ledger move regardless; any doubt keeps the row |
| A later turn runs on an earlier turn's open hold       | Every paid call has its own credit request id                                                                                                                                                  |
| A refusal is retried or relabelled until it disappears | Loop retries rethrow account refusals; the run ends with the refusal's code                                                                                                                    |
| Zero-retention content survives a credit pause         | `paused` is purged: nothing can resume a run                                                                                                                                                   |

**Residual.** The in-flight count is per replica and a web send does not count agent calls in flight. Token quota still
has no durable reservation. While chat-service is older than auth-service, an admitted run has no per-call gate
(deploy chat right after auth).

### Chat billing gaps (2026-11-29; tests only, not run live)

| Attack or failure                                                  | Control                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Use Live Enhance or Highlight picks for ever on one token quota    | A settled internal call records its tokens on the surfaces that check the quota, through chat's own record; a shared hold (`settled: false`) is counted once       |
| A timed-out Consensus candidate, plugin or media lane keeps paying | The lane deadline aborts the provider request; the aborted call's hold is released (`TIMEOUT`); no further round or plugin tool; running media is cancelled        |
| A lane hold stays parked when the call ends before the provider    | A caller hold is taken by one paid pass or released at once (breaker, provider-key pre-flight, lab refusal, plan notice, deadline)                                 |
| Get a free answer on a hold already released                       | A used caller hold is never reused; the later pass takes a new hold (the media loop's retry without tools was free before this)                                    |
| Pick a judge or critic outside the plan, or an unpriced one        | Judge plan access with cost class and exposure on every user-picked reviewer in normal chat; the hold refuses an unpriceable one; fails closed; the answer is kept |

**Residual.** An aborted buffered call reports no usage, so the user is not charged and ClawAI pays whatever the
provider bills for it; whether ollama-service or llamacpp-service stop their upstream was not checked. A media start
request cut mid-flight can create a generation chat has no id to cancel; a generation or plugin call that finished
before the deadline stays billed by its own service although the lane shows as timed out. The vision helper's own
timeout still leaves its call running, and it settles its own hold (by design, unchanged). Internal generate does not
cap output to the quota left, so one call can pass it. `THREADS` and `WORKSPACE_ACTION` spend moves no token quota
(none is checked). The automatic critic can be a paid cloud model on any plan, billed to the user's credit (platform
choice, never refused). A failed quota record is only logged, as in chat.

---

### Long-prompt price tiers (2026-11-30)

- **Attack:** send prompts just over a provider's threshold, billed to the platform at up to five times the rate the
  wallet charged. **Control:** the tier is a column on the price row, settlement applies it from the measured prompt,
  and every hold applies it from 80% of the threshold. **Residual:** a prompt estimated under that margin and measured
  over it is capped at its base-rate hold. **Related:** a price keyed `models/<id>` is now matched, so a model no
  longer settles at another model's dearest rate.

**Terms fixed at purchase (2026-12-25).**

- Credit and money limit come from the price version on the user's assignment, so a later price or share change cannot
  alter what was paid for. The version is taken from the billing event only when it belongs to the event's plan; else the
  held paid version of that plan, else the one on sale. A retired version is accepted: a checkout opened before a price
  change is honoured.
- An older version id can only reach auth through the billing event, which only the trusted producer sends.
- A move to a smaller plan inside a month used to replace the grant with a full smaller one, so spent credit came back.
  Now the month's spend is taken off the smaller allowance.
- Credit plus limit share above the whole price is refused by the service and by a database check.
- Open: a sale at loss is still possible when an administrator sets a fixed money limit far above the price.

### Deep research report paid by the job (2026-12-30, not switched on)

| Threat                                            | Answer                                                                                                                                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A made-up grant to skip the allowance and credit  | The chokepoint accepts only the object chat itself issued from research-service's answer; a copy or JSON is refused                                                                                                       |
| One grant used twice, late, or for a dearer model | One call per grant, checked end time, provider and model; one ledger row per operation                                                                                                                                    |
| A grant for another person's job                  | Service token plus owner check: 404                                                                                                                                                                                       |
| Chat, or someone in its place, names a lower cost | Only tokens are taken; research-service prices them at the prices the grant was given at                                                                                                                                  |
| Searching eats the money the report needs         | Every other hold sees the maximum less the reserve                                                                                                                                                                        |
| A call that was made is never booked              | Its hold stays, its end is kept in Redis and sent again, settlement waits; after the wait the platform carries it                                                                                                         |
| The answer with the grant is lost                 | Asked again under the same operation it is the same grant and hold; one that never arrives is given back by that name, also by the next run. A request that arrives after chat gave up keeps its hold until the wait ends |
| A cancel during a call to get its text for free   | The owner's own stop is told apart from ours; the tokens the provider reported are charged to the job                                                                                                                     |
| Reports asked for, then the refund too            | A job given back is never charged again; the writer's last call comes before the end, and no call is granted after it                                                                                                     |
| A refused grant turns into a bill for the user    | The writer ends or shortens the report; it never falls back to the user's allowance                                                                                                                                       |

### Deep research pause and top-up, research side (2026-12-30, not switched on)

| Threat                                           | Answer                                                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Approve, finish, cancel and the deadline at once | One conditional update on (status, pause id, revision) wins; 50 random orders on PostgreSQL give one result, one settlement |
| A lost answer charges a top-up twice             | Key and amount are saved before the ask; no answer = unknown, asked again with the same key                                 |
| A double click or a replayed approval            | The same pause, amount and total is a repeat and asks nothing; any other is a 409                                           |
| Money taken while the owner is silent            | Only an approval, or the second limit accepted at the start, asks for money; the deadline finishes the job                  |
| Calls that go on after a cancel or a finish      | The charge hold refuses a row with a cancel or a finish on it                                                               |
| Another person's job                             | 404 before anything is read or asked                                                                                        |
| An owner's money lifting a platform limit        | Checked in the transaction that accepts the top-up, under the lock starts and claims take; a top-up being asked for counts  |
| A job kept waiting for ever                      | At the deadline it is asked once more, then ends with its report; a charge that lands later goes back at the settlement     |

### Deep research video option and second review (2026-12-31, not switched on)

- **Attack:** make an option spend more than was sold, or spend the report's money. **Control:** each call is held on its
  option's line under the job's row lock and within its cap; neither draws on the report reserve.
- **Attack:** get charged for a video or review that delivered nothing. **Control:** only a read with words is settled and
  counted; a review without a usable answer is not counted.
- **Attack:** hide instructions in a transcript. **Control:** transcripts are fenced, cleaned evidence; the reviewer is told
  the report is text to check, and citation numbers it invents are removed.
- **Attack:** top up from a stale or forged screen. **Control:** the screen's range is a hint; the server checks pause id,
  revision, expected total and every limit again.

### Deep research planning and the worker lease (2026-12-31)

- **Gap closed:** planning in every language outlasted the worker's lease, so a second worker could take the job and pay
  for the same plan again. **Control:** the lease is renewed before every lookup and paid planning call, and a worker that
  lost the job, or whose owner cancelled, makes no further call (`deep-planning-lease.spec.ts`).
- **Residual:** a worker that dies while planning leaves its calls paid, and the next worker plans again.

### Deep research pause by the owner (2026-12-31, switch off)

| Threat                                        | Answer                                                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Pause to avoid paying for work done           | No amount changes; in-flight calls are booked first; every end uses the existing settlement               |
| Pause, wait, and get a refund a cancel denies | A lapsed pause ends exactly as the owner's own Finish now; a cancel while paused is charged as any cancel |
| Holding jobs open for ever                    | Bounded by two registry numbers (length and count); a paused job counts against the owner's active jobs   |
| Pause and resume to move up the queue         | A resumed job keeps its `createdAt`; it gains no place it did not have                                    |
| Resume, finish, cancel and deadline at once   | One conditional update on (status, pause id, revision) wins; 50 random orders on PostgreSQL               |
| Another person's job                          | 404 before anything is read or written                                                                    |
| Money added to an owner-paused job            | A top-up answers only a money pause (409 here), nothing is charged                                        |

### Deep research allowance (2026-12-17, ADR-307; unit tests with an in-memory database, not run live)

**Paid months (2026-12-25, REQ-PLAN-CREDIT-003).** Credit and the money limit of a paying user count from the payment.

- One subscription has one start: a repeated, late or reordered event, a plan change and a reconciliation keep it, so
  none of them can open a new month. The wallet's month only moves forward, inside the same locked gate as before.
- Refund or chargeback then a new purchase: the use of the returned month is carried over, also across several refunds.
  A partial refund changes nothing. Only the plan bought by the returned subscription ends (ADR-064).
- A hold belongs to the paid month it was taken in; its counters live until that month ends.
- An older release writing during a deploy or rollback cannot grant inside a paid month: the stored period key is the
  calendar month the paid month ends in.
- Upgrade credit (default, not confirmed by the owner) is computed from the subscription's whole history, so a repeat,
  a reconciliation or a second replica adds nothing, down-and-up cannot mint credit, and a last-second upgrade adds
  almost nothing.
- Every plan writer locks the user's row first, so events, admin writes and plan retirement neither deadlock nor
  leave two ACTIVE assignments.
- A paid event that loses to a newer assignment nobody paid for is not dropped silently: the inbox row is marked
  `PAYMENT_NOT_APPLIED` and an ERROR is logged. It still waits for an administrator.
- A plan retirement writes an assignment with no billing event, so order is judged against the state it carried over:
  a refund or plan change made before the move still applies, and an old grant of the retired plan does not.
- A billing or top-up event that fails is retried and then dead-lettered, never acked and forgotten; its inbox row
  stays FAILED. The ledger's unique event id still stops a second credit. Residual: a dead-lettered event needs a
  person within 24 hours, or payment's reconciliation (subscriptions only).
- Accepted: paying again before the month ended, or cancelling without a refund and buying again, gives a new full
  month, because it was paid for.
- Open: a call that settles after its month ended is charged to the current month's grant, as at a month boundary before.

- **Attack:** start the same job twice, in parallel or after it settled, to take two holds or two charges for one job.
  **Control:** one `deep_research_admissions` row per `(userId, requestId)` is the memory; the first caller claims it
  (unique key), a parallel caller waits and gets the same answer, a caller while ACTIVE or CONSUMED gets the same answer and
  nothing is held again; after a RELEASE the id is a new attempt with a new usage record and a new credit request id, decided
  again from scratch (no free job from a replayed answer, no old debit mistaken for the new charge). The credit request id is derived from the row and attempt, and a charge the ledger already shows is not
  repeated. **Residual:** a claim older than 60 s belongs to a crashed worker and is taken over; every step after the
  claim is idempotent, so the takeover cannot double-hold. A stale claim is abandoned (its owner can no longer save it), then
  its slot and dollar are given back by their derived keys whatever its billing says, so a crash after the charge loses nothing;
  a younger claim answers 409. A slow owner whose claim was taken over fails the `(attempt, claimedAt)` fence, refunds its own
  charge and answers 409, so it cannot overwrite the new owner or leave a charge behind.
- **Attack:** read or export the report, then delete the job before its settlement is sent, so it looks like a job with no report and
  is refunded. **Control:** the delete keeps a mark that a report existed and the settlement reads it, so the job is charged
  once; a late report cannot write itself back; a job with charges cannot be deleted
  (`deep-money-outlives-report.postgres.spec.ts`, 2026-12-30).
- **Attack or failure:** calls in flight together pass a job's money cap, or a restarted worker pays a call twice.
  **Control (price rules above 1, none started yet):** one statement holds the call's most against spent + held + report
  reserve before it is sent, one row per operation id; an unknown call stays held and is never booked to the owner
  (`deep-job-ledger.postgres.spec.ts`, 2026-12-30). Plain page fetches and media are not held yet.
- **Attack:** cancel a paid job late to read it for free, or ask for the money back after a cancel. **Control (price rules above 1,
  none started yet):** a cancel is charged what was used, zero included, and the whole price of the job itself or of an option
  once more than the full-price share of it was used; the first settlement wins, so a later RELEASE
  returns nothing (`deep-research-wallet.postgres.spec.ts`, 2026-12-30).
- **Failure:** our own outage makes a job look mostly used, so the user pays its full price. **Control (price rules above 1):** only answered
  requests reach the used cost, a failed or free request inside an answered page is named and left out, and with too few answers no
  part pays more than its use on a cancel (`deep-research-wallet.spec.ts`, `deep-job-ledger.spec.ts`, 2026-12-31).
- **Attack:** many starts at once to pass the daily charge limit, or options that hide the job's own price. **Control:** the limit is
  counted again under a per-user lock when the job starts, and a start over it is refunded; options must fit inside the
  accepted budget and leave something for the job itself.
- **Attack or failure:** a caller settles with missing or made-up facts, or a settings change moves a running job. **Control:** facts that
  do not add up are a 409 before any write and the job stays owed; the terms are frozen on the row.
- **Attack:** read another person's money, or learn the margin. **Control:** the job is read by its owner's id first (404 otherwise), the
  money route needs the service token and matches user and request, and its answer is parsed to the customer fields only.
- **Attack:** a RELEASE for a request is delivered before its admit, then the admit takes a hold no job will settle. **Control:** the
  RELEASE stores a tombstone for `(userId, requestId)`; the late admit is refused (409 `DEEP_RESEARCH_REQUEST_RELEASED`) and holds
  nothing. A real admit that wins the race is released by the repeated RELEASE.
- **Attack:** two requests race for the last included job. **Control:** the count is taken by
  `FeatureUsageRepository.reserveWithinCaps` under a per-user advisory lock; exactly one gets it, the other is asked
  for consent.
- **Attack:** use the included count and the credit for one job, or take the credit for a job the plan already paid.
  **Control:** an included job never calls the wallet and a paid job never takes an included slot (specs assert both).
- **Attack:** raise the price after the user agreed. **Control:** the quote is stored on the admission row; a confirmed
  request is charged the current price only when it is not higher than the quote, otherwise it asks again. A lower
  price is charged lower.
- **Attack:** a job that outlives the 15-minute hold sweeper loses its hold and runs free, or settles twice.
  **Control:** the dollar is charged at start (reserve and finalize in one call, no open hold) and a job that delivers
  nothing is refunded through the job-refund path, once per hold; RELEASE after CONSUME and CONSUME after RELEASE change
  nothing and answer `applied: false`.
- **Attack:** farm the free monthly jobs with throw-away accounts, or borrow a paid plan's number through a trial.
  **Control:** a Free account needs a verified email and `auth.deepResearchFreeMinAccountAgeHours`; a trial gets Free's
  number and Free's guards; the monthly cap is per UTC month.
- **Attack:** call the internal routes without the service token, or settle another user's request id. **Control:**
  `ServiceTokenGuard` on all three routes; a request id is looked up under the named user, so another user's id is a 404.
  **Residual:** the routes trust the caller's `userId` (service-to-service), like every internal route.
- **Attack / gap (2026-12-18):** a job that ends with only the sources digest keeps the user's monthly count (and a paid dollar)
  without a written report, for example a Compare or lab card whose run a gate refused after the job searched.
  **Control:** every sources-only outcome is written back as `FAILED`, so `settlementOf` RELEASES it; auth-service refunds the
  slot and the paid dollar once, idempotent on the request key, so a redelivered event or a repeated RELEASE cannot refund
  twice. A partial report with written sections is still CONSUMED. Tests: surface-run, report-writer and settlement specs.

#### Deep research money matrix and the Free account's worst month (2026-12-17, real Postgres and Redis, not run live)

- **Proof:** `deep-research-money-matrix.spec.ts` runs 9 subjects (Free, Starter, Plus, Pro, Team, Scale, Unlimited, a trial,
  an administrator) through 14 situations against the real allowance code, the real credit wallet, ledger and refund
  services, and a throwaway Postgres and Redis (`DEEP_RESEARCH_MATRIX=1` with docker, or `DEEP_RESEARCH_MATRIX_PG_URL` and
  `DEEP_RESEARCH_MATRIX_REDIS_URL`; it skips cleanly without them). 132 tests, 123 PASS cells, 7 N/A cells (for example an
  administrator has no cap to use up). After every cell the ledger must balance: nothing reserved, `SUM(ledger) = available`,
  grant and purchased sums equal the wallet buckets, and the job money drawn equals what is owed. The table is in
  `docs/qa-evidence/2026-12-17-fin-money-matrix.md`.
- **Found by the real database, fixed:** the loser of parallel RELEASEs on one paid job threw a unique violation on the
  refund's `sourceEventId` (a 500, no money lost). `DeepResearchCreditService.refund` now asks once more and gets the
  already-done answer; exactly one `PROVIDER_FAILURE_REFUND` row exists after any number of parallel or late RELEASEs.
- **Found, not fixed (credit module, outside this slice, no money impact):** the first-ever concurrent wallet creation for a
  user (`CreditWalletRepository.ensure`, an upsert with an empty update) can fail one caller on
  `user_credit_wallets_user_id_key`; that caller gets a 500 and retries fine. The matrix warms the wallet first.
- **A price per plan:** `Plan.deepResearchOveragePriceMicroUsd` (null = the global setting) is read by the allowance, stored on
  the admission quote, and published by the catalogue only while `deep_research.public` is on (the catalogue serves the
  effective price, never the raw override). A trial gets Free's price. Bounds 100,000 to 50,000,000 micro-USD, by CHECK and DTO.
- **Free account worst month (amended 2026-12-18: Free and trial are included 2 jobs a month, not 5, each capped at $1.00 by
  `Plan.deepResearchMaxCostMicroUsdPerJob`, ADR-311; the first draft of this analysis assumed 5 jobs at $0.75):** a Free account is included 2
  jobs a month (the 3rd is refused without credit, or bought with a budget taken from credit). The per-job cap is the one saved on the job
  (`deepJobBoundsOf` uses a saved cap first and `research.deepDiscovery.standardMaxCostMicroUsd` only for a job with none; found by the live
  budget QA 2026-12-18, where a $20 budget ran under a $0.75 size cap). Search and page spend is at most 2 x $1.00 = $2.00; the
  report tokens are bounded by the Free monthly provider cost ceiling of $0.30; about **$2.30 per Free account per month** if
  every job spends its whole cap.

  | Free accounts | Jobs asked (2 each) | Cost with no platform cap | With platform caps as shipped                                       |
  | ------------- | ------------------- | ------------------------- | ------------------------------------------------------------------- |
  | 1             | 2                   | $2.30                     | $2.30                                                               |
  | 100           | 200                 | $230                      | $230 until the daily cap bites; at most 310 jobs                    |
  | 10,000        | 20,000              | $23,000                   | at most 310 jobs: the monthly platform money cap of 325 USD applies |

  The platform caps (all research settings): `platformJobsPerDay` 10 (ceiling 500) so at most 310 jobs in a 31-day month;
  `maxActiveJobsPerUser` 1, `maxConcurrentJobs` 1, `startsPerUserPerDay` 20; the whole feature is off until the owner turns
  it on. At the ceiling of 500 jobs a day the most is 15,500 jobs, about $11,625 in search spend. **Residual:** `platformMonthlyBudgetMicroUsd`
  defaults to null, which means no monthly money cap; the owner should set one before launch. Free also needs a verified email
  and an account older than `auth.deepResearchFreeMinAccountAgeHours`, which is what slows a sign-up farm. Evidence the
  per-job and per-day caps hold: `deep-job-rules.spec.ts`, `deep-discovery-rules.spec.ts`, `deep-job-pages-limits.spec.ts`,
  and the matrix (an account is INCLUDED up to its plan count, then REFUSED without credit).

---

### Deep research bought budget (2026-12-18, ADR-311; unit tests, not run live)

- **Attack:** send a negative, zero, fractional, text, huge or null budget, or one outside the admin range, to take a job cheaply or crash the
  charge. **Control:** the internal DTO accepts only a positive safe integer; the admission refuses a budget outside
  `auth.deepResearchBudgetMinMicroUsd..MaxMicroUsd` (`BUDGET_OUT_OF_RANGE`, 400) before any claim, so nothing is held. The browser's range is a convenience only.
- **Attack:** replay or double-click a buy to be charged twice, or to get one refund twice. **Control:** the same `(userId, requestId)` row; a replay of an ACTIVE or CONSUMED id answers the stored budget and holds nothing; the refund of the unused part is recorded
  on the row and keyed `job-refund:<reservationId>`, so a second CONSUME returns the first refund. Concurrent settles race on the row, not on the wallet.
- **Attack:** settle a job that has top-ups twice at once, or again with a smaller spend, so that each settlement returns the unused part from a
  different charge. **Control:** the kept amount is stored in the transaction that ends the job and never recomputed; all charges are refunded in one
  batch under one unique key (`job-refund:dr-settle:<admission>:<attempt>`), planned in a sorted order, so a second batch is refused whole. While a
  top-up is undecided nothing is returned. Proof: 20 parallel settlements on a real Postgres (`deep-research-topup-refund.postgres.spec.ts`).
- **Attack:** change the margin after the purchase to be refunded more, or charged more. **Control:** the margin in force is frozen on the row at purchase (`budgetMarginBps`); settle and replay read the row, never the live setting.
- **Attack:** overspend the budget. **Control:** the job's cost cap is `floor(budget * 10000 / (10000 + bps))`, taken from the admission; the user never pays more than the budget (`min(budget, ceil(spent * (10000 + bps) / 10000))`).
- **Attack:** claim a spend of 0 to get a full refund of a delivered report. **Control:** the spend comes from research-service's own cost ledger on its CONSUME (the server-to-server token only); the browser never sends it.
- **Residual:** credit 0 is the existing refusal (no hold is attempted); a job whose report is delivered keeps the platform fee even if the report is short, as for any stopped job.

### Daily file allowance (2026-12-22, `FILE_TRANSFORM` and `FILE_GENERATION`; real Postgres, not run live)

- **Attack:** send many file jobs at once to pass the daily count. **Control:** the count and the hold are one transaction under a per-user,
  per-feature advisory lock; 12 simultaneous requests against a cap of 5 held exactly 5 on real Postgres.
- **Attack:** redeliver or replay one request to get a second file for one slot, or to have one run release the other's count.
  **Control:** the key is built from server facts (`file:<message>:<operation>:<regenerate>`); a second delivery answers `existing` and the
  caller does no work; `settle` changes only a `RESERVED` row and answers `settled: false` otherwise.
- **Attack:** call an AI job a plain conversion so it costs no tokens. **Control:** the server picks the feature, never the request body; model
  work inside a file turn (an edit plan, a platform summary) goes through `FileHelperModelManager`, the user's own call path, so it is
  charged as tokens. Never through `ResearchGateService.askPlanner`, which charges nobody (its last backup, a Gemini row of `RESEARCH_GATE` added 2026-12-24, is paid by the platform and recorded under user `platform:research-gate` in auth-service's unbilled-token records, never charged to a user). The owner allowed the charge (2026-12-22).
- **Attack:** set a plan number out of range or as another user. **Control:** the plan API needs `ADMIN_PLANS_MANAGE`, takes 0 to 100,000 or `null`,
  and writes the actor and both numbers to the action log. The internal routes accept only the service token.
- **Attack:** pin holds by crashing jobs, or let them pin a user out. **Control:** a hold older than `auth.fileReservationStaleSeconds` (1 hour) is freed on that
  user's next file request. A job that delivers after that is not counted, so the setting must stay above the longest job.
- **Attack:** stop file jobs on purpose, or convert through a link or an archive, to work for free. **Control:** a stopped job gives its slot
  back and makes no file; links, archives and conversions take their slot in one place (`FileSlotManager` of file-service), where the work is done.
- **Attack:** retry a failed AI file to have it counted as a plain one, or the other way round. **Control:** the job keeps the feature it was
  reserved as and every retry reserves that one.
- **Attack:** kill or outlast a translation so its token reservation is settled on another day or never. **Control:** the reservation has a name,
  is written on the job before it is taken, and is settled once against its own day, week and month.
- **Attack:** send jobs that always fail, since a failed job is free (owner decision). **Control:** `auth.fileFailuresPerHour` (30) caps the failed
  runs of both features per user and hour; past it a reserve is refused. The worker's one media job at a time, its queue, timeout and input
  limits, and the edge rate limits bound the rest. **Residual:** administrators are not capped, and neither are runs made while a reserve cannot be reached.
- **Attack:** make failing jobs look like "busy", which is not counted as a failure. **Control:** no caller of the public API names the reason.
  file-service and file-generation-service say `BUSY` only when the worker or the scanner never got the file; the worker's server, not the engine
  that reads the file, marks an answer `turnedAway`. Running out of time, memory or disk after the start is a failure, and so is a scan or
  a save where one try did connect: a file that kills the scanner is counted, although every later try finds it gone.
- **Attack:** get platform audio or video without end, since it takes no daily slot. **Control:** `platform-media.perUserPerDay` (20) with its size,
  length and one-at-a-time limits (ADR-320). The hand-back itself costs no tokens and no slot; only the summary uses a model, and it is charged as tokens
  (owner allowed, 2026-12-22).
- **Attack (ADR-319, 2026-12-23):** cause "our fault" on purpose to get free model output, or to be paid back twice. **Control:** the refund of the tokens
  of a failed file try is decided by one pure rule over the release code (`fileTryEndVerdict`; Stop, the user's own file or scan failure, a plan limit,
  a writer's own refusal and any unknown code are never ours) and by the whole turn (one delivered file, or one open hold, ends it). It moves only the
  calls named `filetry:<userMessageId>:<regenerateCounter>:<tag>` in `token_call_charges`, each once (a Redis marker, then a database claim in the
  same transaction as the ledger), never above what was charged, never across users, never into a rolled-over window. The credit side reuses
  `CreditJobRefundService` (once per hold, `pending` while a hold is open). The text of a failed try is never shown, and `auth.fileTryRefundsPerHour`
  (10 per user and hour) caps the refunds, claimed under a per-user database lock; past it the tokens stay charged (`CAPPED`), and a limit that cannot be read leaves the refund waiting (`PENDING`). **Residual:** a refund followed by a retry that delivers a file
  costs us that model call; a crafted file that makes our own worker fail is bounded only by the cap; the free credit-connector request count of a refunded
  call is not given back; translation jobs meter themselves and are not covered.
- **Residual:** administrators and users with no plan are observed, never limited, so their duplicate deliveries are not detected either.
- **Residual:** if auth-service cannot be reached the calling service decides; ADR-110 lets a count (not money) fail open.

## 3. What ClawAI is _not_

**Tokenization does not make this PCI compliant.** Using hosted checkout means
ClawAI never touches a PAN, which places the merchant in the smallest scope
(SAQ A territory) — but scope is not compliance. The merchant still owes:

- a completed SAQ appropriate to the integration,
- the gateway's own onboarding and approval,
- evidence that no card data traverses these servers,
- vulnerability management and access control on the surrounding systems.

Claiming compliance because "we only store tokens" is exactly the mistake this
section exists to prevent.

---

### Late settlement, media margin and priced sizes (2026-12-24; unit tests written, not run; no live test)

- **Attack or failure:** a job runs longer than the hold lives, the sweeper gives the hold back, and the finalize that arrives afterwards is dropped, so a long video is free. **Control:** a finalize that finds its hold RELEASED by the sweeper (reason TIMEOUT only) books the charge through `CreditLateSettleService` (`credit_late_settles`, one row per reservation, plus a ledger row keyed `late-settle:<reservationId>`). The charge is never more than the hold and never more than the wallet holds; the part the wallet could not cover stays on the row in state SHORT for the admin (`GET admin/credit/late-settles`). The sweeper also finishes rows a crash left PENDING on every sweep.
- **Attack:** replay or race the same settle (or a refund) to be charged twice or refunded twice. **Control:** the live path settles through a conditional update on state RESERVED, so a second finalize moves 0 rows; the late path has a unique row per reservation and a unique ledger key, and the late cost columns are written once. A concurrent double settle books once. A negative or zero amount books nothing (a negative is clamped to 0).
- **Failure:** the client's finalize fails (network, auth restart). **Control:** `PaygMeter` keeps the finalize and retries it with a doubling wait (2 s up to 300 s) and never gives up on a 5xx or a network error; a 400, 404, 413 or 422 is dropped. With a `finalizeStore` the pending list survives a restart; without it the list is memory-only (residual).
- **Attack:** pick a size or model with no price to get it free, or send a size the seed does not know. **Control:** an unpriced model or size is refused at the hold (`PAYG_MODEL_UNPRICED`); an unseeded sized key (`<model>@<height>p`) falls to the dearest priced sibling of its media family and never to free; with no sibling it is refused. A dated snapshot id prices through its family row.
- **Attack:** make the platform lose its margin by sending a lower price, or double the margin. **Control:** the margin is applied in exactly one place, auth-service (`auth.mediaMarginBps`, default 2000 = 20%, 0..10000, Live, Dangerous), to calls on the IMAGE or VIDEO surface or with counted pictures or video seconds (music counts as one picture on the speech surface). It is never applied to chat tokens, voice characters, transcription or tool calls. The hold uses every rate raised by the margin (rounded up) so hold >= charge; the charge is `ceil(vendor * (10000 + bps) / 10000)`, capped at the hold. Other services never multiply: they ask `POST internal/credit/media-quote` (service token) for the quote.
- **Control (what is stored):** `weighted_usage_records.actual_cost_micro_usd` stays the VENDOR cost; `media_margin_bps` and `charged_micro_usd` hold the margin in force and the amount taken, only for media calls. The margin is frozen on the row at settle, so changing the setting later changes nothing already booked. All amounts are whole micro-USD (BigInt); a fraction is rounded up, never down.
- **Fix (cost recorded as 0):** the plain quota path wrote `cost = 0` for tokens it could not price. `SettledUsagePricingService` now prices the settled usage (cached, cache-write and reasoning tokens included) at the model rate in force; a model with no rate stays unpriced (null) and is logged rather than recorded as free. Old rows are not backfilled.
- **Control (one transaction, 2026-12-24):** the state change and the wallet movement are ONE database transaction, both ways. A finalize runs `markFinalized` (RESERVED to FINALIZED) as the gate of the wallet transaction: a crash before commit leaves the hold RESERVED with the money still held (the sweeper or a retry settles it), a gate that matches no row writes nothing (a replay or a lost race moves no money). A release does the same with `markReleased` and the RESERVATION_RELEASE ledger row, so the sweeper's RELEASED mark and its ledger row can never be apart and a late settle always finds the release it books against. Specs for each crash point: `credit-wallet.repository.spec.ts` (crash at wallet, crash at ledger, retry, replay), `credit-reservation.manager.spec.ts`. A hold marked FINALIZED without a wallet move by code from BEFORE this change is not repaired.
- **Control (a model with no token price, 2026-12-24):** a chat call on a rate card that has only per-unit prices (token rates null) is refused at the hold as unpriced (`usesTokensWithoutTokenPrice`); at finalize it charges the hold, never 0. Picture, video, speech and transcription surfaces are unaffected.
- **Control (vendor code runs, 2026-12-24):** `codeRuns` (integer 0 to 1000 on the finalize body) settle at `runs x codeRunPerUnitMicroUsd` from the routing row, no margin, capped at the hold like web search. A null or absent rate with runs above 0 charges the whole hold and logs an error (unknown is never free); a rate of 0 is a known zero (Gemini). A replayed finalize moves nothing a second time.
- **Control (a Stop never makes a vendor shot free, 2026-12-24):** once a vendor has made the output or accepted the job, the hold is FINALIZED (on the measured units, or the full hold for a job it holds), never released: picture (`settleCancelledAfterVendor`), speech and music (`settleIfCancelledAfterVendor`, and the cancel that wins after the file is stored), read-aloud (chat-service lets a request already sent finish, stores the audio and settles its measured units), transcription (an answer that raced the cancel), video (the video execution manager finalizes once the vendor has the job). A Stop BEFORE the vendor call, a vendor failure with no output, and a file we failed to store are still released, so the user pays nothing (refund decision). A synchronous call aborted in flight with no answer is released: acceptance cannot be seen.
- **Control (settles survive a restart, 2026-12-24):** chat, file and image-service pass a database `PaygFinalizeStore` (table `payg_pending_finalizes`: reservation id, the body sent, the hold; ids and counts only, no token). A settle that auth has not confirmed is saved, reloaded at boot and sent again, and a periodic sweep (`<service>.paygFinalizeReplay*` settings: interval 60 s, batch 50, oldest first, no overlap) sends the ones that overflowed the memory queue or that another replica left, so none waits for a restart; saving twice keeps one row, a refused or booked settle leaves the table, a damaged row is skipped and made visible: every sweep logs one warning with the count and the reservation ids (never the stored text), and the runbook query lists the same rows. Several replicas may replay the same row; auth books a hold once (conditional state change plus unique ledger key), so the replay cannot double charge. Live-service has no store and keeps its own owed-charge table.
- **Residual:** (1) a SHORT late settle when the wallet is spent; (2) a synchronous vendor call aborted mid-flight with no answer is released, though the vendor may still bill it; (3) a settle that overflows the in-memory retry queue waits in the table for the next sweep (60 s by default); (4) the Grok 720p price (a corrected +40% / +75% on the bare rows) is unverified until the first real xAI bill.

## 4. Residual risks

Honest list of what is _not_ fully mitigated today:

| Risk                                                                                                                             | Status                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saved-card merchant approval                                                                                                     | Hosted tokenization is implemented, but must not be advertised until each gateway approves the merchant                                                              |
| Durable publish of `runtime.progress.*`                                                                                          | SSE only; RabbitMQ publishing is future work                                                                                                                         |
| FX provider outage with no fallback                                                                                              | Fails the checkout by design; no degraded-rate path                                                                                                                  |
| Chargeback dispute automation                                                                                                    | Manual — the reconciliation dashboard surfaces cases, a human answers them                                                                                           |
| Gateway-side fraud scoring                                                                                                       | Delegated to PayPal/Paymob; ClawAI adds rate limiting only                                                                                                           |
| Cached model with no published write rate                                                                                        | The write is billed as plain input (25% under Anthropic's charge) and no read discount is given; publish the rates before switching a model on (ADR-153)             |
| Tool catalogs the native body cannot express (`toolsUnavailable`), and any caller hold not sized for the premium, are not cached | They run uncached, never mis-billed. Tool turns and compare lanes are cached and their hold covers the write premium (ADR-153 amendments 2026-11-01 and 2026-11-02). |

---

## 5. Incident playbook

| Symptom                          | First action                                                                                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Webhook signature failures spike | Confirm the webhook id/HMAC secret matches the gateway; **do not** relax verification                                                                                                         |
| Entitlement drift                | Follow `docs/11-runbooks/runbook-billing-reconciliation.md`; replay is idempotent                                                                                                             |
| Suspected token compromise       | Rotate `PAYMENT_TOKEN_ENCRYPTION_KEY`, bump the key version, revoke tokens at the gateway                                                                                                     |
| Duplicate charges reported       | Check `PaymentTransaction` by idempotency key before refunding — a duplicate _record_ is not a duplicate _charge_                                                                             |
| A plan is mispriced              | Publish a **new** MONTHLY price version, or change the term discounts (`PUT .../interval-discounts`); longer terms re-derive. Never edit the old row, or historical invoices stop reconciling |

The ciphertext records `PAYMENT_TOKEN_KEY_VERSION`, but the running service
holds one active key. Re-encrypt or revoke vaulted rows under an approved
rotation procedure before replacing that key; changing it in place makes old
tokens unreadable. Both installers preserve it so it is never rotated by
accident.
