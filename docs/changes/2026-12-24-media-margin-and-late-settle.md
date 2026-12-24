# Media margin, late settle, priced sizes (2026-12-24)

Money wiring for the provider-tools work. Tests are written and not run on Windows; the lead runs them in Linux.

## What changed

- auth-service: `auth.mediaMarginBps` (20% default), applied once; vendor cost and charged price both stored (`media_margin_bps`, `charged_micro_usd`); `POST internal/credit/media-quote`; late settle (`credit_late_settles`, `GET admin/credit/late-settles`); cost-0 fix on the plain quota path.
- shared-entitlements: finalize retry queue with optional store; `PaygMeter.quoteMedia`.
- routing-service: `isPriced` counts per-unit prices; catalogue returns the six per-unit fields.
- connector-service: `GET /connectors/models-by-kind`; media models added to the priced-and-exposed list.
- frontend: registry-setting text for `auth.mediaMarginBps` in 13 locales (non-English unreviewed by a native speaker).

## Migrations (additive only)

- `apps/claw-auth-service/prisma/migrations/20261224120000_credit_late_settles`
- `apps/claw-auth-service/prisma/migrations/20261224130000_media_margin_columns`
- `apps/claw-connector-service/prisma/migrations/20261224120000_model_kinds_for_media`

## Not changed on purpose

- No `claude-haiku-4-5-20251001` row: it prices through the seeded `claude-haiku-4-5` family row ($1 input / $5 output per million tokens, `apps/claw-routing-service/src/modules/router-models/constants/model-cost-seed.constants.ts` line 275).
- Existing cost-0 usage rows are not backfilled.

## Closed in the second pass (2026-12-24)

- A hold's state change and its wallet movement are one transaction (finalize and release); the sweeper's RELEASED mark and ledger row are one transaction.
- A chat call on a card with only per-unit prices is refused as unpriced (never priced at 0).
- Retry settings: `chat.paygFinalizeRetryBaseDelayMs`, `...MaxDelayMs`, `...MaxPending`, same with `file.` and `media.`; `PaygMeter` lifecycle hooks and `EntitlementsModule.forRootAsync`. Live-service uses the package defaults (no registry in that role) and its own owed-charge collector.
- `codeRuns` on the finalize path (shared-types, shared-utilities, shared-entitlements, auth credit): priced at the routing row's `codeRunPerUnitMicroUsd`, no margin, null rate charges the hold, 0 is free.
