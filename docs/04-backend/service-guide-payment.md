# Payment Service (`claw-payment-service`)

> Migrations named here with a 14-digit date are Prisma 7 history, in `apps/claw-payment-service/deprecated-prisma7-migrations/`: reference
> only, never run, edit or add to it. The schema is `prisma/contract.prisma` ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

> Port **4018** · PostgreSQL **`claw_payments`** (host port 5453) · Redis · RabbitMQ
> Source: `apps/claw-payment-service/` · Rules: `apps/claw-payment-service/CLAUDE.md`

## What problem it solves

Before this service, a ClawAI `Plan` was something an administrator granted by
writing a row. There was no way for a user to buy one, and no economic rail
stopping a single user from consuming an unbounded amount of paid cloud
inference. This service closes both gaps: it turns a **verified** PayPal or
Paymob payment into an entitlement, and it is the system of record for every
financial fact ClawAI holds.

## The invariant everything else protects

> **A paid entitlement can only originate from a verified payment or an audited
> admin grant.**

Every design decision below exists to make that true even when a client lies, a
webhook is forged or replayed, a gateway times out mid-capture, a message is
delivered twice, or two upgrade requests race.

## Where it sits

```
browser ──► nginx :443 ──► payment-service :4018 ──► PostgreSQL claw_payments
                                   │
                                   ├── signed internal HTTP ──► auth-service   (plan + price of record)
                                   ├── internal HTTP ─────────► routing-service (model cost)
                                   ├── outbound HTTPS ────────► PayPal / Paymob
                                   │
                                   └── transactional outbox ──► claw.events ──► auth inbox
                                                                            └─► audit-service
gateway ──► nginx :443 /api/v1/payments/webhooks ──► payment-service (signature verified)
```

## Ownership boundary

| Concern                                                                                                                                                                       | Owner       | Reached via                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------- |
| Billing customers, subscriptions, checkout sessions, transactions, refunds, invoices, proration quotes, gateway mappings, vaulted tokens, webhook events, idempotency, outbox | **payment** | (owned)                                   |
| Users, plans, price-of-record, quotas, entitlement projection                                                                                                                 | auth        | signed internal HTTP + `billing.*` events |
| Model identity, cost class, per-million rates                                                                                                                                 | routing     | internal HTTP                             |
| Sanitized audit history                                                                                                                                                       | audit       | `billing.*` events                        |

**No cross-database access.** External identifiers are stored as validated
opaque strings with no foreign key — a payment row can name a `userId` but can
never join to it.

## Money representation

| Quantity        | Representation                            | Why                                                              |
| --------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| Plan price      | integer **minor units** (`$5.00` → `500`) | `0.1 + 0.2 !== 0.3`; a float in a billing path is a wrong charge |
| Provider cost   | integer **micro-USD**                     | per-token prices are far below one cent                          |
| FX rate         | integer scaled by `FX_RATE_SCALE`         | keeps conversion exact under integer arithmetic                  |
| Proration ratio | integer scaled by `PRORATION_RATIO_SCALE` | one rounding, at the final boundary                              |

All arithmetic goes through `@claw/shared-utilities` (`money`, `proration`,
`fx`). The linter bans `Math.round` and `parseFloat` in this service's logic files:
`Math.round(-0.5) === 0` while `Math.round(0.5) === 1`, so a credit and the
charge it offsets would round asymmetrically. Use `roundHalfUpDivide`.

`null` means **unlimited**. `0` means **disabled**. They are never
interchangeable.

### Two FX subsystems, never one

`modules/fx` settles charges. `modules/display-fx` shows prices. They share the
scaled-integer arithmetic and no policy at all — see
[ADR-097](../13-adr/adr-097-display-fx-separate-from-settlement-fx.md).

|               | `modules/fx` (SETTLEMENT)        | `modules/display-fx` (DISPLAY)               |
| ------------- | -------------------------------- | -------------------------------------------- |
| Safety margin | `FX_SAFETY_MARGIN_BPS`           | none — a margin on a price is a quiet markup |
| Rounding      | none; exact                      | commercial, to a readable increment          |
| Storage       | `FxQuote` row, financial history | Redis, expendable                            |
| Expiry        | correctness guarantee            | performance knob                             |
| Failure       | **closed** — refuse the checkout | **open** — render canonical USD              |
| Upstream      | `EXCHANGE_RATE_API_BASE_URL`     | Frankfurter, then fawazahmed0/exchange-api   |

`DisplayFxRate` deliberately has no `quoteId`, no `expiresAt` and no
`safetyMarginBps`, so it does not fit anywhere a gateway adapter takes an
amount. If you find yourself importing `DisplayFxService` into a checkout,
gateway, invoice or refund path, stop: that is the moment the invariant breaks.

The public resolver is `GET /api/v1/billing/display-currency` — unauthenticated,
rate-limited at nginx, allowlisted currencies only, and with no `?ip=` parameter,
because an endpoint that geolocates an arbitrary address is an open proxy living
inside a billing service. Operational procedure:
[`runbook-display-fx-outage.md`](../11-runbooks/runbook-display-fx-outage.md).

## Card data and PCI

ClawAI is **never** in the card-data path. Both gateways use hosted checkout and
tokenization, so a PAN never reaches these servers.

**Never stored, logged, or accepted:** PAN, full card number, CVV/CVC,
magnetic-stripe data, 3-D Secure challenge data, card OTP, or any raw provider
body that could contain them.

**Stored:** the gateway's own token, AES-256-GCM encrypted at the application
layer with a random nonce and AAD bound to `userId|gateway|paymentMethodId`,
carrying a key version so rotation does not orphan existing rows — plus masked
metadata (brand, last4, expiry month/year).

`PaymentMethodView`, the only payment-method shape that crosses a service or
network boundary, is _structurally_ incapable of carrying card data.

Tokenization existing does **not** make the merchant PCI compliant. The real
obligations are documented in `docs/03-architecture/billing-threat-model.md`.

## Configuration model

A gateway is enabled only when its **entire** credential set is present. A
partial set does not half-enable it — a checkout that reaches PayPal without a
webhook id can be paid but never verified, which is strictly worse than the
gateway being absent. `AppConfig` validates the whole set; `GET /api/v1/health`
reports `configured: true|false` per gateway without ever echoing a credential.

Production **fails fast** when PayPal is configured but still pointed at
sandbox: real customers must never reach a gateway that will not settle.

## Migrations and seeding — run once, at startup

Startup still migrates and seeds. Both are made **provably once**:

1. `tools/prisma/migrate-service.mjs` consults the `prisma.ledger` table and applies
   only what is unapplied, so a container restart applies nothing new.
2. A PostgreSQL **advisory lock** serializes concurrent replicas: exactly one
   evaluates and applies while the others wait and observe the finished state.
3. Versioned seeders are keyed `(name, version)` in **`seed_executions`** with a
   content checksum. A row that reached `COMPLETED` never runs again. A seeder
   edited without bumping its version aborts loudly rather than silently
   applying different data to production.

This is why `claw.sh reset:credentials` warns explicitly about the payment database:
subscriptions, invoices and payment history are financial records and are not
recoverable.

## Security posture

- **Redaction** is broad by default: authorization and cookie headers, every
  gateway signature header, and the entire request/response body are redacted in
  the pino config, alongside token- and secret-shaped field names. A payment
  service handles more secret-shaped values than any other service, and a leaked
  gateway token in a log is a full compromise of that credential.
- **Error responses** carry a stable `BillingErrorCode` and an i18n key only —
  never a stack trace, provider payload, secret identifier, or cost-budget
  figure.
- **Raw body** is preserved (`rawBody: true`) because gateway signatures cover
  the exact bytes sent; re-serialized JSON would fail verification.
- **Webhook routes are unauthenticated by design** — a gateway cannot present a
  ClawAI JWT. Authenticity comes from mandatory constant-time signature/HMAC
  verification inside the service. nginx caps those bodies at 256k and applies a
  dedicated `payment_webhooks` rate zone.
- **Rate limiting** at the edge (`payment_writes`, 20 r/m) in addition to the
  application throttler, because checkout creation and payment-method setup are
  what an attacker hammers to farm trials or brute-force a reference.
- **No caching** on any billing or payment route: billing state is per-user and
  changes on payment.

## Internal service API

The payment service exposes three service-authenticated read routes. They are
reachable only on the internal service network and are deliberately absent from
nginx. Like every route they sit under the global prefix `/api/v1`; a caller that
leaves it out gets a 404:

| Route                                              | Purpose                                         |
| -------------------------------------------------- | ----------------------------------------------- |
| `GET /internal/payments/transactions/:id/status`   | Bounded transaction status projection           |
| `GET /internal/payments/subscriptions/:id/status`  | Bounded subscription status projection          |
| `GET /internal/payments/users/:userId/entitlement` | Payment's authoritative paid-entitlement answer |

Every route requires `Authorization: Service <INTER_SERVICE_AUTH_TOKEN>`.
Comparison is constant-time, missing/wrong schemes are rejected, inputs and
outputs are Zod-validated, and unknown record responses use one generic 404
shape. No provider transaction body, gateway subscription identifier, vaulted
token, or card metadata crosses this boundary.

Auth consumes `billing.entitlement.reconcile_requested`, calls the user-scoped
entitlement route with the shared service-token wrapper, validates that the
response belongs to the requested user, and applies the current payment truth
through its durable inbox and canonical entitlement applier. No service publishes that event today: the repair runs only
when someone publishes the message by hand. A "not paid" answer ends only a plan that the same subscription
bought: a granted plan, a trial or a user payment has no record of is left as it is, and so is
everything when payment cannot be asked. A failed lookup is
marked failed and rethrown for broker retry; one retry claimant wins
atomically.

## Admin per-user billing panel

`GET /api/v1/admin/billing/users/:userId/subscription` (`ADMIN_PLANS_MANAGE`)
backs the subscription modal on the admin users page. Already proxied — it sits
under the `/api/v1/admin/billing` prefix nginx routes here, so it needed no
infrastructure change.

It answers three questions no stored column does, and each derivation has a trap:

- **`monthsPaid`** — how many billing periods were actually paid for. There is no
  counter; it is derived by summing the calendar span of each PAID invoice.
  Counting invoices instead would under-report an annual subscriber by a factor
  of twelve.
- **`nextRenewalAt`** — `currentPeriodEnd`, but **null** when
  `cancelAtPeriodEnd` is set or the status is not entitlement-bearing. Presenting
  a period end as "when they will re-pay" for a subscription that will not renew
  is a false statement to an operator making a retention decision.
- **`totalPaidMinor`** — one row **per currency**, never a single summed total.
  Rule 28.4: cross-currency summation is banned, and a lifetime-value figure is
  exactly where someone is tempted to break it.

The auth-owned half of the same modal (plan, entitlement grant, free-trial
standing) is served by auth-service at
`GET /api/v1/admin/users/:userId/plan-overview`, on the **same** permission so
the two halves cannot load independently. Neither service reads the other's
tables; the frontend fetches both and renders them together.

## Health

`GET /api/v1/health` (public) returns:

```json
{
  "status": "ok",
  "service": "payment-service",
  "database": "ok",
  "gateways": [
    { "gateway": "PAYPAL", "configured": false, "mode": "sandbox" },
    { "gateway": "PAYMOB", "configured": false, "mode": "EGP" }
  ]
}
```

Checkout offers every gateway that is **enabled** (`GET /api/v1/billing/gateways`);
there is no static per-gateway hide. Paymob appears once an admin enables it. Set all five credential fields first: the
list checks only the Enabled flag, and a partial set fails at charge time (see the
runbook, "Paymob (2026-09-30)").

`status` degrades when the database is unreachable, so the aggregator at
`health-service:4009` surfaces impaired payments rather than silently passing.
The endpoint reports _configuration_ only — never whether a specific key is
valid, which would let an unauthenticated caller probe the merchant setup.

## Events published

All eleven flow from a **transactional outbox** written in the same database
transaction as the state change, so an entitlement event can never be lost
between "payment committed" and "message published". Auth consumes them through
an **inbox** keyed on the envelope's `eventId`, making RabbitMQ's at-least-once
delivery safe.

`billing.subscription.{activated,renewed,upgraded,downgrade_scheduled,cancelled,expired,past_due,suspended}`,
`billing.payment.{refunded,chargeback}`,
`billing.entitlement.reconcile_requested`.

`activated`, `upgraded` and `downgraded` also carry `paidPeriodStart` / `paidPeriodEnd` (ISO-8601 UTC): the row's current
period after the change, without grace. Before 2026-12-25 only `entitlementValidUntil` (with grace) was sent. The
entitlement response of the internal API is unchanged.

Every payload carries `eventId`, `schemaVersion`, `producer`, `causationId`,
`correlationId`, `occurredAt` and `entitlementValidUntil`. Auth rejects unknown
schema versions, duplicate event ids, non-payment-service producers for paid
activations, and stale events whose `entitlementValidUntil` predates the stored
value.

## How a price becomes a charge

This service does not own prices and never copies them. Auth-service holds them
as immutable `PlanPriceVersion` rows; payment-service reads one over a signed
internal API and stores its **id** on the checkout session. That indirection is
what makes a repricing incapable of rewriting what an existing subscriber
already agreed to pay.

```
browser                payment-service                 auth-service
   │  planId, interval, gateway   │                          │
   ├─────────────────────────────►│                          │
   │  (no amount, no currency,    │  GET /internal/plans/price│
   │   no userId — those are      ├─────────────────────────►│
   │   server-resolved)           │  Authorization: Service … │
   │                              │◄─────────────────────────┤
   │                              │  { id, amountMinor, … }   │
   │                              │                           │
   │                              │  Zod-validate: a price that is not a
   │                              │  non-negative integer is REFUSED.
   │                              │  Zero/negative never reaches a gateway.
   │                              │
   │                              │  FX (Paymob only): quote USD→EGP, freeze
   │                              │  the rate id onto the session.
   │                              │
   │                              │  COMMIT the session row  ← before the
   │                              │                            gateway call
   │                              ├──────────► PayPal / Paymob
   │◄─────────────────────────────┤  hostedCheckoutUrl
```

The session is committed **before** the provider is contacted. If the provider
call then succeeds but its response is lost, we still hold a record of what was
intended, so reconciliation has something to match the money against.

`ChargeResolverService` is the only place a charge is derived, and it reads
nothing from the request body.

## Renewal is by hand

There is **no automatic renewal** (state on 2026-12-25). Nothing creates a gateway subscription (`encryptedGatewaySubscriptionId`
is written as `null` on activation) and no job charges anyone. A term ends at `entitlementValidUntil` (period end plus the grace
setting), the lifecycle reconciliation expires it, and the customer buys again. Checkout names the buyer to auth-service, which
answers the price that buyer pays: a subscriber whose term is still running keeps the price they paid until the
[price change mail](service-guide-auth.md#what-a-buyer-is-charged-2026-12-25) was sent to them; others pay the price on sale. A plan-change quote names the buyer the same way, and `GET /api/v1/billing/plans`
shows the signed-in user the prices they will be charged. A subscription keeps its
own `planPriceVersionId` and `amountMinor` for the whole term, so publishing a new price changes nothing already paid.
The billing page offers no button for the plan a customer is already on, and "pay again early" is not a supported path.

### A second purchase is refused before money moves (2026-12-25)

| Path                                    | What happens while another subscription still has paid time                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CheckoutService.start`                 | `SUBSCRIPTION_ALREADY_ACTIVE` (409); no session, no gateway call. An idempotent replay still returns the original session                                                             |
| `startPlanChange`                       | The upgrade path, with the two conditions below                                                                                                                                       |
| PayPal return / SDK                     | Refused after the capture claim and **before** capture; the session is `FAILED` with that code                                                                                        |
| Paymob (captures on its own side)       | Activation is refused; the capture is written as a `CHARGE` row (`CAPTURED`, no subscription, `failure_code`), logged as an error, and the existing automatic compensation refunds it |
| PayPal webhook, checkout reconciliation | Same row and error log; the webhook event is `FAILED` and sends no money back itself; reconciliation settles the session as before                                                    |

"Paid time" (`holdsPaidTime`) means `current_period_end` is in the future. **Grace is access, not paid time:** a customer in
grace (`ACTIVE` with an ended period, or `PAST_DUE`) may buy the same or another plan; the new period starts at the payment and
the old row is marked `EXPIRED` in the activation transaction (no `EXPIRED` event; `ACTIVATED` replaces the assignment).
One exception: a row still tied to a gateway subscription (older rows only) is refused until that subscription is ended, so
nothing is collected twice. Activating one session twice at once returns the winner's subscription.

A plan change (quote and confirm) needs paid time left: in grace the plan is bought again. An upgrade keeps the running
period, so it must keep the same billing period; another one is refused with `PLAN_CHANGE_INTERVAL_MISMATCH` (409) and
can be bought once the current period ends. A downgrade is scheduled for the period end and may change it.

Finding a refused capture: it is listed in admin **Refunds** while money can still be returned or its automatic refund is
unfinished, and `POST /api/v1/admin/billing/refunds` (`ADMIN_PLANS_MANAGE`) refunds it by transaction id. No invoice is issued and
no refund message is sent to the customer.

### Rules around one payment (2026-12-25)

| Rule                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No session status write may leave `COMPLETED`; activation claims completion first, with one conditional update                                                         |
| A simultaneous first purchase reads the customer row the winner inserted                                                                                               |
| A paid top-up that loses its activation race is not marked `FAILED`                                                                                                    |
| An ended subscription is replaced by one conditional write (no retry), which clears its downgrade; the downgrade job skips rows that no longer hold the user's key     |
| A full refund or chargeback of a replaced subscription sends no entitlement event (auth revokes by user), so auth also logs no `BILLING_PAYMENT_REFUNDED` audit for it |
| A gateway reversal of a refused capture completes our pending refund and is never counted as a chargeback                                                              |
| An automatic refund stops after `payment.automaticRefundMaxAttempts` (default 12): status `FAILED`, an error log with ids only, and the Refunds page asks for a person |

The Refunds page shows the state as a badge (`PENDING`, `NEEDS_ATTENTION`) and disables the button when nothing is left to return.
The races are proven against a real Postgres by `second-purchase.postgres.spec.ts`, switched on with `PAYMENT_RACE_PG_URL`
(a throwaway database with `npm run migrate` applied). CI does not set it.

### Refund status writes and credit top-up refunds (2026-12-25)

Every write of a refund status after a gateway call is one conditional statement. A late timeout cannot reopen a finished or
accepted refund; a gateway event that arrives while our own call (automatic or by hand) is still open completes that row instead
of recording a second one; and a hand refund of a refused capture that fails opens the automatic one, so the retry stays alive.

Migration `20261225000000_allow_credit_topup_refunds` lets a `CREDIT_TOPUP` charge be refunded under the same balance
protection as a plan charge, and auth receives `billing.credit.topup_reversed`. Auth takes back at most the unspent
purchased credit ([rule](../business/credit-refund-and-reversal.md)).

- Events that failed before this change are **not** replayed; a redelivery is still a duplicate.
- An administrator refunds a top-up by transaction id. The Refunds page shows top-ups in a second section, **read only**
  (2026-12-25): `GET /api/v1/admin/billing/refunds/topup-transactions?page=&limit=` (`ADMIN_PLANS_MANAGE`, 20 rows by
  default, at most 100) gives each captured top-up with what was paid, refunded (`SUCCEEDED` rows), in progress
  (`PENDING`), unused and refundable. A fully refunded one stays listed. Unused and refundable are `null`, shown as
  "Not known", when auth cannot give the balance. The list is a preview: the refund reads the balance again under the
  user's lock. A chargeback writes no refund row, so it does not show here.
- **Hand refunds of bought credit stop at the unspent part** (owner decision, 2026-12-25). Only `CREDIT_TOPUP` charges; plan refunds and automatic refunds are unchanged, and a dashboard refund is still
  only recorded. Payment reads `GET /api/v1/internal/credit/wallet/:userId`, takes `min(purchased, available)`, subtracts the
  user's open hand refunds of top-ups and the reversals unsent or sent within `payment.creditReversalSettleMs`, converts to
  money (rounded down) and reserves under a per-user advisory lock. Refusals: `REFUND_EXCEEDS_UNSPENT_CREDIT` (409, `max` in
  minor units) and `REFUND_CREDIT_BALANCE_UNAVAILABLE` (503, `payment.creditBalanceTimeoutMs`).
- **Which row an answer belongs to.** Gateway answers and events take the charge's row lock, so one refund never becomes two
  rows. Before refunding a failed refund again, check the gateway.
  The admin sees only the general gateway message.
- **A refund the gateway did not answer** stays `PENDING` with `failure_code` `REFUND_ANSWER_UNKNOWN`, keeps its amount
  reserved and shows **Answer unknown** on the Refunds page. Only an explicit refusal by the gateway makes it `FAILED`.
  PayPal: asking again for the same amount resends under the same request id; anything else is `REFUND_OUTCOME_UNKNOWN` (409). Paymob: nothing is resent and the answer is `REFUND_CHECK_GATEWAY_DASHBOARD` (409).
- A refund is marked open before the gateway is called, so no second one starts beside it (`REFUND_IN_PROGRESS`, 409) and
  an automatic Paymob refund is sent by one caller only. A mark older than `payment.refundCallSettleMs` counts as
  unanswered. A resend is checked against the unspent bought credit again, keeps the reservation whatever the answer,
  and is offered for 30 days. An unanswered top-up refund appears on the Refunds page.
- **Closing an unanswered refund** (`ADMIN_PLANS_MANAGE`): `POST /api/v1/admin/billing/refunds/:refundId/resolution`
  with `outcome` `REFUNDED` (needs `providerReference`) or `NOT_REFUNDED`, and a `note`. Only for an unanswered refund
  (`REFUND_NOT_UNKNOWN` otherwise), under the charge's lock, so one of two admins counts. `REFUNDED` books it once like a
  gateway answer (ledger row, credit reversal or entitlement); `NOT_REFUNDED` marks it `FAILED`. No gateway refund call is
  made. `GET .../:refundId/gateway-state` shows Paymob's read-only order inquiry next to the choice.
- A second click with the same key returns the first refund. The Refunds page keeps one key per refund until it gets an
  answer.
- Every further successful Paymob payment on one checkout is returned on its own.
- A payment-failed event moves only an `ACTIVE` or `PAST_DUE` subscription.
- Known open points are recorded internally.

The billing pages and public policies say "paid until" and "pay again", never "renews". What a price change tells a paying
customer: [rollout and notice](../business/rollout-and-notice.md).

## How a payment becomes an entitlement

Both gateway handlers follow the same order, and the order **is** the security
design:

1. **Verify the signature/HMAC** over the raw bytes. A rejected signature is
   recorded (never silently dropped — a forgery attempt is a signal an operator
   needs) and nothing further happens.
2. **Claim the event.** The `(gateway, providerEventId)` unique index arbitrates
   replays, so two replicas receiving the same retry cannot both win.
3. **Read the order back from the gateway.** We never activate on what the
   webhook body says the amount was — only on what an authenticated
   server-to-server read tells us.
4. **Activate**, in one transaction with the outbox row that informs auth.

`PaymentActivationService` re-checks the amount against the session's own
recorded figure even though the adapter already verified it. A mismatch fails
the session with `PAYMENT_AMOUNT_MISMATCH` rather than being accepted with a
warning.

Both webhook endpoints always answer `200 {"received": true}`. A 4xx would make
the gateway retry, and telling a forger their signature was rejected only tells
them to try another one.

## Current status

Live: config, infrastructure, error model, health, Docker (dev + prod), nginx,
TLS SANs, CI matrix, installers, `seed_executions`, billing schema, both gateway
adapters, FX quoting, proration, the transactional outbox, signed plan-catalog
client, checkout and subscription management, webhook verification,
entitlement activation, locked reconciliation/lifecycle sweeps, and the
service-authenticated internal status/reconcile API, standalone payment-method
setup, first-class partial/full refund operations with an admin ledger, and
immutable invoice PDF rendering with durable SMTP delivery and authenticated
owner downloads.

Public pricing is live from auth-service's plan catalog. The admin surface now
publishes append-only price versions at
`POST /api/v1/admin/plans/:id/price-versions` and reads them at the matching GET
route. Payment-service exposes these `ADMIN_PLANS_MANAGE` operations:

| Route                                                      | Purpose                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| `GET /api/v1/admin/billing/dashboard`                      | Integer microUSD revenue, provider cost, margin, refund, and drift data |
| `GET /api/v1/admin/billing/dashboard/price-version-counts` | Subscriber counts by immutable price version                            |
| `GET/POST /api/v1/admin/billing/refunds/*`                 | Refundable ledger and idempotent partial/full refunds                   |
| `POST /api/v1/admin/billing/reconciliation`                | Owner-safe manual reconciliation run                                    |

Dashboard aggregation reads provider cost only through auth-service's signed
`GET /internal/billing-metrics/provider-costs` projection. It never joins databases,
mixes currencies, or uses floating point. Hidden frontend navigation is not an
authorization boundary; every admin endpoint enforces the permission itself.

All scheduled outbox, lifecycle, invoice-delivery, and reconciliation jobs use
Redis owner-token locks: acquire with `SET NX EX`, release with atomic
compare-and-delete, and release from `finally`. Work remains bounded,
idempotent, and resumable if a replica dies.

Plan retirement is part of the same reconciliation owner scope. Payment polls
auth-service with `Authorization: Service`, runtime-validates the bounded
response, preserves any user-scheduled plan override, and optimistically stores
the replacement plan/slug/immutable price/amount for the current period end.
The existing paid period is unchanged. When the snapshot becomes effective, a
retirement replacement emits `billing.subscription.upgraded` with zero
proration rather than falsely describing the administrative migration as a
customer downgrade.

## Related

- `apps/claw-payment-service/CLAUDE.md` — service rules
- `docs/06-data/environment-variables.md` — full env reference
- `docs/11-runbooks/runbook-billing-reconciliation.md` — reconciliation diagnosis and safe recovery
- `docs/11-runbooks/runbook-failed-billing-sweep.md` — lifecycle/outbox/invoice sweep recovery
- `rules/28-billing-integrity-and-api-contracts.md` — immutable billing and API contract rules
- `docs/13-adr/adr-064-refund-ledger-and-entitlement-policy.md` through ADR 067 — financial-record and job decisions
- `.claude/Integrations/secure-subscriptions-payments__PLAN.md` — Phase-0 plan
- `docs/13-adr/adr-083-credit-topup-checkout-purpose.md` — credit top-up as the third checkout purpose (amends ADR-066)
- `docs/03-architecture/payg-credit.md` — the connector-credit mechanism end to end
- `docs/11-runbooks/runbook-payg-credit.md` — deploying, verifying and killing PAYG credit

---

## Credit top-up (ADR-083)

`POST /api/v1/billing/credit-topup/checkout-sessions` — body
`{ packageId, gateway, idempotencyKey }`, **never an amount**. The price and the
credit granted come from an immutable `CreditPackageVersion` fetched from
auth-service, exactly as a plan price does.
`GET /api/v1/billing/credit-topup/packages` proxies the catalog so the checkout
UI has one origin. Both inherit the existing `/api/v1/billing` nginx location;
no new location was added.

Settlement reuses the purpose-agnostic
`/billing/checkout-sessions/:id/complete-*` routes and passes through
`PaymentActivationService`, the single door between "a gateway says money moved"
and any entitlement change. The amount and currency are still revalidated
against the session.

`CheckoutSessionPurpose.CREDIT_TOPUP` required a third branch on
`checkout_sessions_purpose_fields_check` — it carries no plan fields but does
carry an amount, so it satisfied neither existing branch and every insert would
have failed at the database.

A refund reverses a **proportional** share of the credit; auth clamps it to the
unspent purchased balance and the wallet never goes negative. A credit reversal
does **not** revoke the plan entitlement (ADR-064).

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## Account deletion (2026-12-12)

The one `user.deleted` subscriber cancels live PayPal subscriptions first (a failed cancel fails the event so it is retried; only the +24h round goes on, with an error log), deletes checkout, proration,
idempotency, payment-method and outbox rows, then anonymises the invoice, transaction, refund, subscription and billing
customer rows in one transaction (they stay for law and accounting). Order, the migration that lets the immutable-invoice
trigger accept an `erased:` user id, and the known edge:
[`apps/claw-payment-service/CLAUDE.md`](../../apps/claw-payment-service/CLAUDE.md), section "Account deletion" ([ADR-293](../13-adr/adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md)).

PayPal answers a successful cancel with 204 and no body. Since 2026-12-24 the shared HTTP client reads 204 and 205 as
success; before, it failed on the empty body and a cancel that had worked was counted as failed.

## Admin-tunable settings (rule 76, ADR-295, ADR-297)

payment-service is the second service wired to `@claw/shared-settings`. `modules/tunable-settings/` hosts the registry for the `payment.*`
keys; the design is auth's ([auth guide](service-guide-auth.md#admin-tunable-settings-rule-76-adr-295)) with three differences: the path, the
actor and the scrape.

**Keys** (each default is the old constant, pinned by `payment.settings.spec.ts`):

| Key                                   | Default            | Bounds               | Danger / fail mode                         | Replaces                                                      |
| ------------------------------------- | ------------------ | -------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| `payment.checkoutSessionTtlMs`        | 1,800,000 (30 min) | 600,000 to 7,200,000 | dangerous, **refuse** until the first load | `CHECKOUT_SESSION_TTL_MS`                                     |
| `payment.planCatalogTimeoutMs`        | 5,000              | 1,000 to 30,000      | caution, default                           | `PLAN_CATALOG_TIMEOUT_MS`                                     |
| `payment.outboxDrainBatchSize`        | 50                 | 1 to 100             | none, default                              | `OUTBOX_DRAIN_BATCH_SIZE`                                     |
| `payment.invoiceDeliveryBatchSize`    | 20                 | 1 to 30              | none, default                              | `INVOICE_DELIVERY_BATCH_SIZE`                                 |
| `payment.adminUserRecentInvoiceLimit` | 24                 | 1 to 100             | none, default                              | `ADMIN_USER_RECENT_INVOICE_LIMIT`                             |
| `payment.automaticRefundRetryBaseMs`  | 60,000 (1 min)     | 60,000 to 300,000    | caution, default, next run                 | `AUTOMATIC_REFUND_RETRY_BASE_MS`                              |
| `payment.planCatalogCacheTtlMs`       | 60,000 (1 min)     | 15,000 to 300,000    | caution, default, live                     | `PLAN_CATALOG_CACHE_TTL_MS` and `CREDIT_PACKAGE_CACHE_TTL_MS` |

`IDEMPOTENCY_RETENTION_MS` had no reader and is deleted. A session already open keeps the expiry stored on its row.

**Two money-adjacent keys (ADR-299, 2026-12-12).** `payment.automaticRefundRetryBaseMs` is the first wait before an automatic refund is retried
(`RefundRepository.markAutomaticAttemptFailed` reads it before it writes `nextAttemptAt`, outside any transaction; each further failure doubles
it, at most 64 times). The compensation cron fires every minute, so less than 60 s does nothing; at 300 s the longest wait is about 5.3 h, which
caps how long a customer's captured payment waits for its refund. A double refund is stopped by the idempotency key and the `providerRefundId`
guard, never by this number. `payment.planCatalogCacheTtlMs` is the one lifetime of the two display lists `listCatalog` and `listCreditPackages`
(they used to share a constant); 15 s is the floor so a short value cannot stampede auth-service. The charge path (`requireActivePrice`,
`requireActiveCreditPackage`) is uncached and stays so. `PLAN_PRICE_VERSION_CACHE_TTL_MS` (1 h) stays a constant, `invariant(immutable-row)`:
a price version row never changes, so its cache lifetime cannot change an amount.

**Tables** (migration `20261212130000_tunable_settings`, additive, idempotent, no seeded rows): `tunable_settings` and the append-only
`tunable_setting_history`. The actor columns are opaque auth user ids with no foreign key; account erasure nulls them in the same
transaction as the ledger anonymisation ([ADR-293](../13-adr/adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md)).

**Routes** (under `/api/v1/admin/billing`, which nginx already sends to this service; `/api/v1/admin/tunable-settings` is auth's):

| Route                                                    | Permission              | Notes                                                                                                                        |
| -------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/billing/tunable-settings`                    | `ADMIN_SYSTEM_VIEW`     | `{ scope: 'payment', items }` with bounds, default, value, version, source, danger, canEdit                                  |
| `GET /admin/billing/tunable-settings/:key/history?limit` | `ADMIN_SYSTEM_VIEW`     | newest first; default 50, at most 200                                                                                        |
| `PUT /admin/billing/tunable-settings/:key`               | `ADMIN_SETTINGS_MANAGE` | body `{ value, reason, expectedVersion }`; 400 out of bounds or wrong type (with `min`, `max`), 409 stale (`currentVersion`) |
| `DELETE /admin/billing/tunable-settings/:key`            | `ADMIN_SETTINGS_MANAGE` | body `{ reason, expectedVersion? }`; resets to the default                                                                   |

The admin page is the generic one at `/admin/settings/payment` (frontend constant `REGISTRY_SETTINGS_API_BASES.payment`).

**Observability.** `GET /api/v1/metrics` is new on this service (internal only, no nginx route); series `claw_payment_settings_*` as in
[metrics and dashboards](../08-runtime-devops/metrics-and-dashboards.md#settings-registry-payment-service-adr-297-2026-12-12); alerts in
`infra/prometheus/rules/payment-settings.rules.yml`.

**Runbook.** A bad edit: `DELETE` the key (default returns, audited). A stale or invalid stored value is refused by the reader and reported
(`ClawPaymentSettingsInvalidValue`); the last good value or the default is served. Rollback of the release: the older image ignores the two tables.

## Update 2026-12-18 - catalogue passes the Deep research money cap (ADR-311)

The plan-catalogue schema has no per-job spending cap field (2026-12-30): one an older auth-service still sends is stripped before anything reaches a browser.

## Subscription status: cancelled, paid end, gateway renewal (2026-12-25)

`GET /internal/payments/subscriptions/:id/status` also returns `cancelAtPeriodEnd`, `currentPeriodEnd` (the paid end,
without grace) and `gatewayRenews` (an older row the gateway may still collect for). auth-service reads them before the
price change email: it states the paid end, and tells nobody who cancelled or who is still charged by a gateway.

## Deep research plan fields in the catalogue (2026-12-31)

The plan catalogue passes `deepResearchPayAsYouGo` and `deepResearchRetentionDays` through from auth, so the
billing page keeps its Deep research line after the price switch.
