# Claw Payment Service — Development Rules

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

> **Migrations, VERY STRICT:** `deprecated-prisma7-migrations/` is REFERENCE ONLY: never used, run, edited, added to,
> copied or named by a script (old migration names below are that history). Change `prisma/contract.prisma`, then
> `npm run migrate:dev -- --name x` (`prisma/migrations/app`). [Rule 52](../../rules/52-every-schema-ships-a-migration.md), [ADR-360](../../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

## Service Overview

Owns everything financial: billing customers, checkout sessions, subscriptions,
billing periods, payment transactions, refunds, invoices, proration quotes,
gateway mappings, vaulted payment-method tokens, webhook events, reconciliation,
idempotency and the transactional outbox.

Runs on port **4018** with its own PostgreSQL database (**`claw_payments`**,
host port 5453).

## The one rule that matters most

**A paid entitlement can only come from a verified payment or an audited admin
grant.** No client input, no redirect query parameter, and no unverified webhook
may ever move a user onto a paid plan. If you are about to write code that sets
a plan from something a browser sent, stop.

## Ownership boundary

This service **owns** billing state. It does **not** own:

| Concern                                | Owner           | How we reach it                           |
| -------------------------------------- | --------------- | ----------------------------------------- |
| Users, plans, prices-of-record, quotas | auth-service    | signed internal HTTP + `billing.*` events |
| Model identity, cost class, cost rates | routing-service | internal HTTP                             |
| Audit history                          | audit-service   | `billing.*` events on `claw.events`       |

There is **no cross-database access**. External identifiers (userId, planId,
planPriceVersionId) are stored as validated opaque strings with no FK.

## Money rules (non-negotiable)

1. Every amount is an **integer minor unit** (`$5.00` → `500`). Never a float.
2. Provider cost is **integer micro-USD**. Never a float.
3. Arithmetic goes through `@claw/shared-utilities` (`money`, `proration`, `fx`).
   Oxlint bans `Math.round` and `parseFloat` in service/manager/adapter/
   repository/controller files — `Math.round(-0.5) === 0` but
   `Math.round(0.5) === 1`, so a credit and the charge it offsets would round
   asymmetrically. Use `roundHalfUpDivide`.
4. Round **once**, at the final minor-unit boundary.
5. Prices come from the database (`PlanPriceVersion`), never from env, never
   from the client.
6. `null` means unlimited. `0` means disabled. They are not interchangeable.
7. **`modules/display-fx` never touches a charge.** It localizes PRICES —
   Frankfurter then fawazahmed0/exchange-api, Redis-cached, commercially
   rounded, failing open to USD. `modules/fx` settles charges — persisted quote,
   safety margin, strict expiry, failing closed. Same arithmetic, opposite
   policies, and the two must never meet. `DisplayFxRate` carries no `quoteId`,
   no `expiresAt` and no `safetyMarginBps` so it cannot reach a gateway adapter.
   See ADR-097 and `rules/45-display-currency-versus-settlement-currency.md`.
8. **Only `X-Real-IP` is a trustworthy address.** nginx overwrites it with
   `$remote_addr`; `X-Forwarded-For` is APPENDED to, so its head is
   attacker-controlled forever, and `CF-IPCountry` is blanked at the proxy until
   ClawAI actually sits behind an edge that rewrites it.

## Card data

ClawAI is **never** in the card-data path. Both gateways use hosted checkout /
tokenization, so a PAN never reaches these servers.

**Never store, log, or accept:** PAN, full card number, CVV/CVC, magnetic-stripe
data, 3-D Secure challenge data, card OTP, or a raw provider request/response
body that could contain them.

**Do store:** the gateway's own token (AES-256-GCM encrypted at the application
layer, AAD bound to `userId|gateway|paymentMethodId`, with a key version) plus
masked metadata (brand, last4, expiry month/year).

Tokenization existing does **not** make ClawAI PCI compliant. See
`docs/03-architecture/billing-threat-model.md` for the real obligations.

## One paid subscription at a time (2026-12-25)

Never take money the database will refuse to turn into a plan. `CheckoutService.start` and the PayPal pre-capture step refuse
while `holdsPaidTime` (`billing/utilities/paid-time.utility.ts`) is true; a row whose paid time is over is replaced inside the
activation transaction. A capture that cannot be activated is written down (`recordRefusedCapture`) and never silently dropped.
A new payment path must do the same. No checkout-session status write may leave `COMPLETED`; activation claims it first
(`claimSessionCompletion`). Superseding a subscription clears its scheduled change, and a later refund of the replaced row must
not revoke the user. Automatic refunds stop at `payment.automaticRefundMaxAttempts`. Race proof:
`second-purchase.postgres.spec.ts` and `refund-races.postgres.spec.ts` (`PAYMENT_RACE_PG_URL`, throwaway database only).
Refund status writes are conditional: never write by id alone after a gateway call. A new charge type that can be refunded
needs the `enforce_refund_balance` trigger updated too.
A hand refund of a top-up is capped at unspent bought credit (`TopupRefundCapService`, owner 2026-12-25); gateway answers and
events take the charge row lock. A refund with no gateway answer is never `FAILED` and never resent unless the gateway
dedupes it (PayPal request id); adapters mark a refusal with `refusalDetails`. Every gateway refund call is marked open first
(`reserveForCall`, `claimAutomaticCall`, `claimResend`); never call a gateway refund without one.
`RefundResolutionService` records what an admin saw and must never call a gateway refund. Subscription events carry `paidPeriodStart` / `paidPeriodEnd` (row period, no grace).
Grace is not paid time: only a future `current_period_end` (or a live gateway subscription) refuses a new purchase. Detail: `docs/04-backend/service-guide-payment.md`.

## Gateway adapters

`PaypalAdapter` and `PaymobAdapter` are the **only** files permitted to make
gateway HTTP calls. Everything else goes through them. Each adapter must:

- validate every response with Zod before it becomes trusted state,
- bound every request with a timeout and an explicit retry policy,
- retry only idempotent operations, with a provider idempotency key,
- never log a token, payer detail, or response body,
- verify signature/HMAC in constant time before parsing into business state.

## Configuration

A gateway is enabled only when its **whole** credential set is present. A
partial set does not half-enable it: a checkout that reaches PayPal without a
webhook id can be paid but never verified, which is worse than the gateway being
off. See `AppConfig` and `gateway-readiness.utility.ts`.

Production **fails fast** on configured-but-sandbox PayPal.

## Migrations & seeding

Startup migrates and seeds, but **exactly once**:

- `npm run migrate` consults the `prisma.ledger` table, so a restart
  applies nothing new.
- A PostgreSQL advisory lock serializes concurrent replicas — one applies, the
  rest wait and observe.
- Versioned seeders are keyed `(name, version)` in `seed_executions` with a
  checksum. A completed seeder never re-runs; an edited-but-not-reversioned
  seeder aborts loudly instead of silently changing production data.

## Tech Details

- **Port**: 4018
- **Database**: PostgreSQL (`claw_payments`), host port 5453
- **Cache/locks**: Redis (shared)
- **Broker**: RabbitMQ (shared), exchange `claw.events`
- **Coverage floor**: 92% on all four metrics, from the first commit

## Credit top-up is the THIRD checkout purpose (ADR-083)

`CheckoutSessionPurpose.CREDIT_TOPUP` is not merely a fifth enum member. It
carries **no plan fields** (like `PAYMENT_METHOD_SETUP`) but **does carry a real
amount** (like a subscription), so it satisfies neither branch of
`checkout_sessions_purpose_fields_check`. Migration
`20260829120200_add_credit_topup_checkout` adds a third branch and tightens the
original two to require the three new credit columns be NULL — a subscription
row can never carry credit fields. **Adding the enum member without that
migration makes every top-up insert fail at the database.**

- `isSubscriptionCheckoutSession` is UNCHANGED and still returns false for a
  top-up (its plan fields are null). Use the positive
  `isCreditTopupCheckoutSession`, or `isPayableCheckoutSession` where only the
  money fields matter. Do not loosen the subscription guard.
- The route is `POST /billing/credit-topup/checkout-sessions` — under
  `/api/v1/billing`, which nginx already proxies here. The body carries
  `{ packageId, gateway, idempotencyKey }` and **never an amount**; the price
  comes from an immutable `CreditPackageVersion` fetched from auth-service.
- A partial refund reverses a **proportional** share of the credit, not the
  whole package. Auth clamps the reversal to the UNSPENT purchased balance and
  the wallet never goes negative; spent credit is not refundable.
- A credit reversal must **NOT** revoke the plan entitlement (ADR-064).

`BILLING_CREDIT_TOPUP_SUCCEEDED` is enqueued in the SAME transaction as the
charge. auth-service must be subscribed before this service drains its outbox —
the topic exchange discards a routing key with no bound queue, so an early
publish loses the event with no DLQ while the money is already taken.

## `resolvePeriodEndMs` covers all four billing intervals (2026-09-02)

`resolvePeriodEndMs` (`modules/webhooks/utilities/billing-period.utility.ts`) now
resolves `QUARTERLY` and `SEMIANNUAL` the same way it already resolved `YEARLY`:
by looking up the interval's month count in `MONTHS_BY_BILLING_INTERVAL` and
calling the shared `addCalendarMonths` (`@claw/shared-utilities`) once, rather
than special-casing `YEARLY` as "add 12 months" beside a fixed-days path for
everything else. This was a deliberate behavior fix, not just new-interval
plumbing: a subscription that starts on **29 February** now correctly clamps to
the last day of the target month instead of the old fixed-days arithmetic
silently rolling the period end into March.

## `monthsPaid` is derived from invoices, never stored (2026-09-06)

`GET /api/v1/admin/billing/users/:userId/subscription`
(`modules/admin-user-billing`) is the admin read of one user's whole billing
state. Three things about it are easy to get wrong:

- **`nextRenewalAt` is not `currentPeriodEnd`.** A cancelled, expired or
  refunded subscription still has a `currentPeriodEnd` — there it means "when
  access stops", not "when money moves". The field is null whenever
  `cancelAtPeriodEnd` is set or the status is outside
  `ENTITLEMENT_BEARING_STATUSES`, so an operator is never shown a churned
  customer as about to pay again.
- **`monthsPaid` has no counter behind it.** It is summed over PAID invoices,
  each contributing the calendar-month length of its own `periodStart`/
  `periodEnd`, falling back to the interval of the subscription it was issued
  against when the document carries no period. Calendar months, not days,
  because `addCalendarMonths` clamps 31 Jan + 1 month to 28 Feb and a day count
  would truncate that period to zero. A sub-month period counts as 1, never 0.
  A fully refunded invoice leaves `PAID` and correctly stops counting.
- **`totalPaidMinor` is a list, one integer per currency.** Never one blended
  total (rule 28.4).

`status` and `billingInterval` are plain `String` columns, so the module builds
a draft with `string` fields and `adminUserSubscriptionStatisticsSchema` parses
it into the enum-typed `AdminUserSubscriptionStatistics`. That is a runtime
check, not a cast: an unrecognised status fails there rather than reaching an
admin screen typed as something it is not.

## Checkout lists every enabled gateway; Paymob is not hidden (2026-09-30)

`GatewayConfigService.listCheckout` used to stamp `testingSoon: gateway === PAYMOB`,
which the frontend then filtered out, so Paymob could never be used however the admin
configured it. The field is deleted from `CheckoutGatewayView`; enablement is the
admin `isEnabled` flag, nothing static. The list checks ONLY that flag: the seed sets
it only for a complete five-field set, but an admin can enable a partial one, which is
then offered and fails at charge time (`PAYMENT_METHOD_UNAVAILABLE`), so complete the
fields first. A fresh production install seeds Paymob's mode as `LIVE` (a label only;
`gateway-config-bootstrap.service.spec.ts`). Do not reintroduce a per-gateway constant
that hides a gateway from checkout: `gateway-config.service.spec.ts` asserts the
`testingSoon` key is gone. Runbook:
`docs/11-runbooks/billing-operations.md`, "Paymob (2026-09-30)".

## The plan catalog carries the product features (2026-11-30)

`GET /billing/plans` is a Zod-validated copy of auth's catalog, and a Zod object DROPS every field it does
not name. It passes `featureAccess`, `maxThreadGenerationsPerMonth` and `maxThreadGenerationsLifetime`
through (ADR-242), all optional, so an older auth-service still parses. A new plan-card field auth publishes
is added in `plan-catalog.schema.ts` and its type, or the billing cards never see it. Display only: no charge
is derived from these.

The same holds for `deepResearchJobsPerMonth`, `deepResearchJobSize` and `deepResearchOveragePriceMicroUsd` (Deep
research, 2026-12-17). Auth omits them until its `deep_research.public` setting is on, so the schema keeps them
optional, and an unknown size reads as absent instead of failing the catalogue.

## Commands

```bash
npm run dev              # tsgo --watch + tsc-alias --watch + nodemon
npm run build            # production build
npm run typecheck        # tsgo --noEmit
npm run lint             # Oxlint
npm run test             # vitest run
npm run test:cov         # vitest run --coverage (92% floor enforced)
npm run migrate          # apply migrations
npm run prisma:generate  # regenerate Prisma client
```

## Docker rebuild

```bash
docker stop claw-payment-service
docker rm claw-payment-service
docker rmi claw-payment-service
./scripts/claw.sh service:rebuild payment-service
```

## All standard backend rules apply

See root `CLAUDE.md`. Key points, plus the money/card rules above:

- No `any`, no `!`, no `eslint-disable`, no `console.log`.
- No `process.env` outside `AppConfig`.
- Controllers: 3-line methods, no try/catch, no throw.
- Services: ≤ 30 lines per method. Managers: ≤ 80, complexity ≤ 15.
- Repositories: pure data access, no throw.
- No inline types/enums/constants in logic files.
- Every third-party library wrapped in `src/common/utilities/<name>.utility.ts`.
- Every public method logs `debug` on entry and `error` in every `catch`.

## Base URLs are trimmed in one pass (2026-11-29)

`src/common/utilities/trailing-slash.utility.ts` (`trimTrailingSlashes`) takes the slashes off the end of a configured base URL
by walking back from the end. The pattern it replaced (`/\/+$/`) retried a slash run from every start and cost the square of the
run (200,000 slashes: 12 to 14 s, measured 2026-11-29). Same result, linear. Use it for every new base-URL trim; each service
keeps its own copy (services do not share code outside the `@claw/shared-*` packages).

## Forced password change (ADR-265)

- A caller who still has to change their password gets 403 `PASSWORD_CHANGE_REQUIRED`. The global
  exception filter keeps that code (`pickPasswordChangeRefusalCode`); do not drop it when editing the filter.

## A model is picked from the chat dropdown, never typed (rules/71)

A setting here that names a model is chosen in the UI with the chat dropdown (`ModelPicker`), never a text box or a
list built by the screen, and the route that saves it checks the model against the connector catalogue, not only its
shape. Steps: [`skills/pick-a-model-with-the-chat-dropdown.md`](../../skills/pick-a-model-with-the-chat-dropdown.md).

## Account deletion (2026-12-12)

`modules/account-deletion` subscribes to `user.deleted` (the one and only subscriber; extend it, never add a second).
The same event id is re-published at +1h and +24h (`round` 1 and 2); every step is idempotent and cheap when nothing
is left. Any failure throws, so the broker retries 3 times (5/10/15 s) and then dead-letters. Logs carry the event id,
round and counts, never the user id or a provider reference. Order matters:

1. **Gateway first, fail closed until the final round.** Live PayPal subscriptions (status PENDING, INCOMPLETE, ACTIVE, PAST_DUE, PAUSED,
   CANCEL_AT_PERIOD_END) are cancelled through `PaypalAdapter.cancelSubscription`. The provider id is decrypted with the
   row's own user id as AAD, so this must run before anonymisation. A failure is counted and logged, and the event FAILS before the ledger is anonymised (the
   provider id stays decryptable, the subscription stays live), so the broker and the +1h/+24h rounds retry; only round 2
   goes on, with an error log. Paymob has no provider-side recurring object here (renewal is our scheduler), so nothing to call. Gateway
   payment-method tokens: no adapter has a delete call; our encrypted copy is deleted, and the gateway-side token is
   unusable without it.
2. **Deleted (batches of 500, cap 400):** `CheckoutSession`, `ProrationQuote`, `IdempotencyRecord`, `PaymentMethod`
   (soft-deleted too) and every `OutboxEvent` whose `payloadJson.userId` is the user (pending or published).
3. **Kept but anonymised, in one transaction** (`anonymiseLedger`): `Invoice` (+ lines), `PaymentTransaction`,
   `Refund`, `Subscription`, `BillingCustomer`. Law and accounting need the invoice numbers, amounts, tax, currency and
   dates. Changed: `userId` becomes `erased:<32 hex>` (SHA-256 of event id and user id, same value every round);
   `Refund.reason` becomes `ACCOUNT_ERASED` (operator free text can name the person) and `Refund.requestedByUserId` is
   replaced when the deleted account was the operator; `Subscription` provider id and lookup hash are nulled, live ones
   become CANCELLED so nothing renews; `BillingCustomer` provider customer id and `billingEmail` are nulled and its status
   is `ERASED` (the row stays only because kept subscriptions point at it). `InvoiceDelivery` rows (they hold the
   recipient e-mail) are deleted. Invoice PDFs are not stored: they are rendered on demand from the invoice row, carry no
   name or e-mail, and so need no body deletion. Invoice lines hold plan slug and interval only.
4. **Migration `20261212100000_allow_account_erasure_invoice_anonymisation`.** The immutable-invoice trigger refused any
   `user_id` change. It now accepts exactly one: a value starting `erased:` written inside a transaction that set
   `claw.account_erasure = 'on'` (`set_config(..., true)`). Every other issued fact stays immutable and a delete is still
   refused (ADR-065). Rule 28 item 1 stays true: no amount, date or number is ever edited.

Known edge: a payment that a gateway captures after the checkout session was deleted has no local session to match
(reconciliation reports it); a user who deletes the account mid-payment is the only way to reach it.

## Admin-tunable settings live here (rule 76, ADR-295, ADR-297, 2026-12-12)

[Guide](../../docs/04-backend/service-guide-payment.md#admin-tunable-settings-rule-76-adr-295-adr-297). payment-service is the second
service on `@claw/shared-settings`: `modules/tunable-settings/` owns the `payment.*` keys, mirroring auth's module.

- **A number an admin may retune is a key in `settings/payment.settings.ts`, not a constant.** Read it with
  `settings.get(paymentSettingsRegistry.settings.<name>)` from the injected `CachedSettingsReader` (import `TunableSettingsModule`).
  Today: `checkoutSessionTtlMs` (dangerous, **fail closed**), `planCatalogTimeoutMs`, `outboxDrainBatchSize`,
  `invoiceDeliveryBatchSize`, `adminUserRecentInvoiceLimit`, `automaticRefundRetryBaseMs` (60 to 300 s, caution, read before the `nextAttemptAt`
  write; it only paces retries, the idempotency key and `providerRefundId` stop a double refund) and `planCatalogCacheTtlMs` (15 to 300 s,
  display lists only; the charge path stays uncached). `PLAN_PRICE_VERSION_CACHE_TTL_MS` stays a constant, `invariant(db-column)` (ADR-299). Their old constants are gone; each definition's `default` is the old value,
  pinned by `payment.settings.spec.ts`. **The batch ceilings follow the locks:** `outboxDrainBatchSize` max 100 (lock 300 s) and
  `invoiceDeliveryBatchSize` max 30 (lock 30 s, no row claim): a larger batch outlives its lock and a second replica repeats the work.
- **A checkout session's expiry is `checkoutSessionExpiry(settings)`** (`modules/checkout/utilities`), the only place a session lifetime is
  computed. It is read when the session is opened and stored on the row: retuning never moves an open session, and the key refuses
  (HTTP 503 `SETTING_UNAVAILABLE`, nothing charged) while the registry has never loaded. A spec that builds these services needs a LOADED reader
  (`createLoadedSettingsReader`).
- **Routes are `/api/v1/admin/billing/tunable-settings`**, not `admin/tunable-settings`: nginx sends `/api/v1/admin/billing` here and the
  bare `/api/v1/admin` prefix to auth-service, whose registry owns the other path. `GET` list and `GET :key/history` need
  `ADMIN_SYSTEM_VIEW`; `PUT :key` and `DELETE :key` need `ADMIN_SETTINGS_MANAGE`, a reason and `expectedVersion`; the class is
  `@Roles(ADMIN)`. Out of bounds is a 400, never clamped; a stale version is a 409 with `currentVersion`. The global exception filter copies
  only `min`, `max` and `currentVersion` from a `BusinessException`'s details (`pickSettingsErrorDetails`).
- **The boot seeder is `INSERT ... ON CONFLICT DO NOTHING`** (`TunableSettingsSeederService`). Never an upsert: a deploy would overwrite what
  an admin set. Migration `20261212130000_tunable_settings` is additive and idempotent; the actor columns are opaque ids with **no foreign
  key**, and account erasure nulls them in `anonymiseLedger` (same transaction as the ledger).
- **Every change writes a history row and the audit line `settings.changed`**, ids and keys only. A secret is never a setting.
- **The registry is observable**: `TunableSettingsMetricsExporter` adds `claw_payment_settings_*` to `GET /api/v1/metrics` (new in this
  service: `modules/metrics`, internal only, no nginx route), scraped as `claw-payment-settings`;
  `infra/prometheus/rules/payment-settings.rules.yml` alerts on it. A new section on the scrape goes through
  `PaymentMetricsService.registerSection`. Never put a setting value in a label or log.
- **`payment.billingGracePeriodMs`** (was the env var `BILLING_GRACE_PERIOD_MS`): 3 days, 0 to 7 days, dangerous, fails to its default (refusing would withhold an entitlement after a captured payment). Read when the grace is granted; a stored `gracePeriodEndsAt` is never recomputed.
- **Stays a constant or an env var, on purpose:** gateway retry and token numbers, lock TTLs, the erasure numbers, the paid-invoice scan bound; see ADR-297. Rollback: `DELETE` the key; an older image ignores the tables.

## Plan catalogue: Deep research money cap (ADR-311, 2026-12-18)

The catalogue proxy has no per-job spending cap field (2026-12-30): its schema strips one an older auth-service still sends, so it never reaches a browser.
