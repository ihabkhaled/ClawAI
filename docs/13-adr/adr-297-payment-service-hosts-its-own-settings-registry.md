# ADR-297: payment-service hosts its own settings registry, under `/admin/billing`, with five first keys

- Status: Accepted (2026-12-12). Second service on `@claw/shared-settings`, after auth ([ADR-295](adr-295-business-and-operational-numbers-are-registry-settings.md), [ADR-296](adr-296-the-free-turn-ceiling-is-one-auth-owned-setting.md)).
- Related: [rules/76](../../rules/76-business-and-operational-numbers-are-registry-settings.md), [rules/28](../../rules/28-billing-integrity-and-api-contracts.md), [rules/19](../../rules/19-logging-observability-and-redaction.md), [ADR-293](adr-293-deleting-an-account-wipes-every-service-and-keeps-only-the-money-trail.md), [skill](../../skills/convert-a-constant-to-a-setting.md)

## Trade-off note (rules/76 item 11)

- **Change.** payment-service gets its own registry (`modules/tunable-settings`, tables `tunable_settings` and `tunable_setting_history`,
  boot seed, cached reader, admin routes, `claw_payment_settings_*` metrics and alerts) and converts five constants to keys:
  `payment.checkoutSessionTtlMs`, `payment.planCatalogTimeoutMs`, `payment.outboxDrainBatchSize`, `payment.invoiceDeliveryBatchSize`,
  `payment.adminUserRecentInvoiceLimit`. One dead constant (`IDEMPOTENCY_RETENTION_MS`, no reader anywhere) is deleted.
- **Trigger.** Rule 76 (no tunable constant), ADR-296 deferred this slice. Touches schema (two tables, additive) and a money path (the
  checkout session lifetime), so the note is required.
- **Options.** (1) A registry per service through the shared package, payment hosting its own (chosen: each service reads its own database,
  ADR-295). (2) Put payment's keys in auth's registry (rejected: payment has no read access to auth's database and a hot checkout path
  would need a network call; two owners per table). (3) Keep constants (rejected: rule 76).
- **Cost.** One additive migration, one boot seed, one new import in six modules, one reader injected into six services, a `/metrics`
  endpoint payment did not have, one scrape job. No env var, no frontend screen.
- **Risk if wrong.** The money-adjacent key is the checkout lifetime. A lifetime shorter than the time a customer spends on the gateway
  page lets a payment land on a session that has expired (reconciliation reports it; it needs a refund or a manual match); a longer one
  keeps a stale price payable. So the bounds are 10 minutes to 2 hours around the old 30 minutes, the key is `dangerous` (reason of ten
  characters, change alert), and a session already open keeps the expiry stored on its row. A bad value in the table is refused and
  reported, never clamped.
- **Rollback.** `DELETE` the key (the seeded default returns, audited, no deploy). An older image ignores the two tables and reads its
  constants; the migration is `IF NOT EXISTS` and drops nothing.
- **Fallback if the registry is down.** The reader serves the last good value. Before the first successful load, the checkout lifetime
  **refuses** (`SETTING_UNAVAILABLE`: no session is opened on a guessed lifetime; the checkout needs the database anyway) and the other four
  serve their defaults (a batch size, a list size and a timeout never move an amount).
- **Decision.** Option 1. Every default equals the old constant exactly (a spec pins each), so the first deploy changes nothing.
- **Dissent.** The checkout lifetime could stay a constant, because retuning it is rare and a wrong value touches payments. Kept as a key
  because the incident that makes an operator want it (a gateway that is slow that day) is exactly when a release is too slow, and the
  bounds and the alert cover the typo.

## Decisions

- **Batch ceilings follow the locks (panel finding).** `payment.outboxDrainBatchSize` max 100 and `payment.invoiceDeliveryBatchSize` max 30,
  not 500 and 100: the outbox lock lasts 300 s for a 50-row budget and the invoice lock 30 s with no row claim, so a bigger batch outlives
  its lock and a second replica publishes or e-mails the same rows again. Raise a ceiling only together with the lock or a row claim.
- **A refusing key answers 503 `SETTING_UNAVAILABLE`** (exception filter), not a bare 500; nothing was charged and a retry works.
- **A reset key's version never goes backwards**: the re-created row starts at the highest history version plus one (same as auth).

- **Path: `/api/v1/admin/billing/tunable-settings`**, not `/admin/tunable-settings`. nginx sends `/api/v1/admin/billing` to payment-service
  (`locations.conf` and the distributed template) and the bare `/api/v1/admin` prefix to auth-service, whose registry owns
  `/admin/tunable-settings`. No nginx change was needed; the frontend maps scope `payment` to this base in
  `REGISTRY_SETTINGS_API_BASES` and the generic page works at `/admin/settings/payment`.
- **Permissions as auth's**: read `ADMIN_SYSTEM_VIEW`, write `ADMIN_SETTINGS_MANAGE`, class `@Roles(ADMIN)`, a written reason and
  `expectedVersion`, audit line `settings.changed`. payment-service has no role matrix, so the actor is built from the token
  (`toSettingActor`: an ADMIN holds both, nobody else reaches the service).
- **The error body carries `min`, `max` and `currentVersion`** for a refused write (the generic page reads them). The exception filter
  copies only those three fields from a `BusinessException`'s details (`pickSettingsErrorDetails`); anything else on `details` is dropped.
- **No foreign key on the actor** (payment never joins to auth's database). Account erasure (ADR-293) nulls `actor_user_id` and
  `updated_by_user_id` in the same transaction as the ledger anonymisation, the same end state as auth's `ON DELETE SET NULL`.
- **A `/api/v1/metrics` endpoint on payment-service** (`modules/metrics`, internal only, no nginx route), scraped as `claw-payment-settings`
  (`payment-service:4018`, static target: one instance). Series `claw_payment_settings_*` mirror auth's; rules in
  `infra/prometheus/rules/payment-settings.rules.yml` (`ClawPaymentSettings*`), tests in `rule-tests/payment-settings.rules.test.yml`.

## Kept as constants, with the reason

- Gateway retry counts, base delays and token margins (`PAYPAL_*`, `PAYMOB_*`): they sit on the provider contract and its idempotency
  keys; a later slice decides them with the gateway runbooks.
- `ACCOUNT_DELETION_*`, `ACCOUNT_ERASURE_TRANSACTION_TIMEOUT_MS`: part of the erasure guarantee (ADR-293), not an operator knob.
- Lock TTLs (`OUTBOX_DRAIN_LOCK_TTL_SECONDS`, `RECONCILIATION_LOCK_TTL_SECONDS`, `AUTOMATIC_COMPENSATION_LOCK_TTL_SECONDS`,
  `INVOICE_DELIVERY_LOCK_TTL_SECONDS`) and the retry backoff groups: derived from the job length and the poll interval; they move together.
- `PAID_INVOICE_SCAN_LIMIT` and `INVOICE_LIST_LIMIT`: the scan bound decides the totals the admin sees, so it must move with the list size
  and the money display, not alone.
- `BILLING_GRACE_PERIOD_MS` was an env var and is now the key `payment.billingGracePeriodMs` (2026-12-12, own slice): default 3 days (what production ran), 0 to 7 days, dangerous, fails to its default. A panel of two lenses chose the fail mode: refusing would take a captured payment and withhold the entitlement, or leave a failed renewal unflagged so dunning never starts. Max 7 days is a revenue guard (monthly is the shortest interval); raising it needs a deploy, which is the accepted cost. Stored grace deadlines are never recomputed.
- `DEFAULT_GRACE_PERIOD_MS`, `DEFAULT_COOLING_OFF_HOURS` and `CREDIT_TOPUP_RATIO_BPS` live in `@claw/shared-constants`, have no
  production reader (a spec reads the first two, the third is only quoted in ADR-078) and are not payment-service's to delete.

## Status

Accepted and built. Not done: the remaining baselined payment constants (above), a sidebar link to
`/admin/settings/payment` (the page works by URL; the navigation opens the auth scope).
