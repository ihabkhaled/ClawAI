# Admin model billing badge and the Model exposure panel

Two admin surfaces show whether a model is a **Credit** model (paid from the
user's credit wallet) or **Included** (not metered):

- **Model Prices** — `/admin/smart-router/model-costs`: a Billing column, an
  All / Credit / Included filter with counts, help text, and a per-row link to
  the connector that decides it.
- **Model exposure** — `/connectors/[connectorId]/models` (and the same section
  embedded at the bottom of the connector detail page): a badge on every model.

## Where "Credit" comes from

Billing is decided **per provider, not per model** (ADR-082). The badge copies
that rule exactly, so it cannot disagree with what the wallet is charged:

1. A local provider (`PAYG_EXEMPT_PROVIDERS`: Ollama, llama.cpp, local speech)
   is never metered → **Included**.
2. Otherwise the connector policy decides: a provider is **Credit** when ANY
   **enabled** connector for it has `isPayAsYouGo` ("Credit connector" switch).
   This mirrors connector-service `rollUpPaygPolicy`.
3. A provider with no connector row falls back to `PAYG_DEFAULT_PROVIDERS`,
   the same fallback auth-service `isMeteredProvider` uses.

Code: `src/utilities/model-billing.utility.ts` (pure, unit-tested). Data:
`useProviderCreditPolicy` reads the same `GET /connectors` the Connectors page
uses, through `fetchAllConnectorsForCreditPolicy`, which pages at the API's
100-row maximum (the default page is 20, and a single call silently dropped
connectors from the roll-up). The query key sits under
`queryKeys.connectors.lists()`, so toggling the switch refreshes every badge.

There is **no per-model credit flag**, on purpose: billing would ignore it. To
change a model's billing, change its provider's connector switch. No backend
change was needed; a server-joined field on `/router-models/costs` is only
worth adding if the 60 s auth-service policy cache must be reflected exactly.

## Rate-card routes are admin-only (2026-11-02)

These four routes in routing-service `model-cost.controller` were readable by any signed-in user and are now `@Roles(ADMIN)` + `ADMIN_MODELS_MANAGE`: `GET /router-models/costs`, `GET /router-models/costs/:provider/:model`, `POST /router-models/costs/estimate`, `POST /router-models/costs/price`. The Model Prices page is an admin page and is unaffected. A non-admin surface (the model picker) gets only the cost band through chat-service `POST /chat-messages/model-access` (`costClass`, `coveredByAllowance`; ADR-198 amendment). Live 403 as a non-admin is not yet proved (QA record `2026-11-02-model-picker-cost-marks`).

## Plan model access

The admin plan editor configures access by explicit model or cost class. The
marketing plan cards display those classes, so Free and paid access is visible
before signup. `PREMIUM` and `ULTRA` are paid-only by default; admins can adjust
the class grants for each plan. Auth entitlements and routing enforce the same
policy, so hiding a model in the picker is not the security boundary. See the
[paid model access feature note](../features/paid-model-access/README.md).

The frontend production build uses Next.js Webpack mode because the current
Turbopack build fails to resolve the generated Google Font loader in CI. Keep
`.browserslistrc` as the single Browserslist configuration; duplicating its
targets in `package.json` makes Webpack's CSS minifier fail.

## Responsive layout (both pages)

- Card/table switch is the `touch:` variant, the same as `ResponsiveTable`:
  cards on a phone and on a tablet in either orientation, a table on a mouse.
- Long lists render 50 rows at a time with "Show more" (`useIncrementalList`).
- On touch, filters move into a bottom sheet; the Model Prices filter bar and
  the exposure bulk-action bar stay sticky while scrolling.
- Both pages sit in a `max-w-screen-2xl` container, so a 2560px screen does not
  stretch rows.
- Exposure table: own scroll region with a sticky header, `text-start` headers
  (RTL-safe), select-all checkbox in the header, selected count, per-row menu
  (Expose / Unexpose with a confirm step), localized "Last seen", translated
  lifecycle, skeleton loading, and empty / no-match states.

## Shared fix

`DataTable` used to pass ResponsiveTable only the card-body columns, so the
mobile-title column (the Model name on Model Prices) disappeared from the
desktop table in every DataTable consumer. `ResponsiveTable` now takes
`tableColumns` (all columns) separately from `columns` (card body). Cards are
`position: relative`, so `sr-only` spans no longer stretch the document.

## Kind column and "Why hidden?" (2026-11-22)

- Each row shows its **kind** (`ModelKindCell`: Chat / Tool / Embedding / Audio / Reranker). A kind the chat
  picker never shows (`isChatPickerKind`: CHAT, or AUDIO that generates audio) adds "Not offered in chat" and the
  reason the sync recorded (`kindReason`), or a generic sentence for rows not re-synced since.
- **"Why hidden?"** (`ModelVisibilityButton`, under the model name, table and card) opens
  `ModelVisibilityDialog`, which fetches `GET /connectors/model-visibility` only while open
  (`useModelVisibility`, key `connectors.modelVisibility`) and lists every gate with Pass / Fail / Unknown /
  Skipped, the backend's evidence (English data, shown in `<bdi>`), and the sync trail.
- After an expose, keys the server returns in `notInPicker` show a warning above the bulk bar
  (`notInPickerKeys`). The expose itself is allowed: it serves tool use.
- Copy: `adminConnectors.visibility.*` in `locales/model-visibility-translations.ts` (13 locales).

## Audio input rate on the Model Prices page (2026-11-29)

Some models price audio input apart from text (Gemini Flash-Lite: routing seed v19, `audioInputPerMillionMicroUsd`). The page now
shows and edits it:

- **Table**: an "Audio input" column after "Cached input". A model with no separate audio rate shows "No rate" (audio is billed at
  the input rate), never `$0.00`. A catalogue row from an older routing-service that does not send the field reads the same way.
- **Edit dialog**: an "Audio input rate ($ per 1M tokens)" field with a help line, prefilled from the row, validated like the other
  rates (plain decimal, up to six places, at most $1,000), sent as integer micro-USD with every publish. An empty field is sent as
  `null`, not `0` (0 would make audio free). It is not tied to the input/output pair rule.
- Money still moves by string slicing (`utilities/model-cost.utility.ts`); `utilities/__tests__/model-cost-form.utility.test.ts`
  round-trips the audio rate, and `components/admin/model-costs/__tests__/model-cost-audio-rate.test.tsx` covers the column and
  the form.
- A publish mints a new version; routing carries over every rate the request does not mention (cache write, reasoning,
  per-unit rates).
- Copy: `adminModelCosts.table.audioInputRate`, `adminModelCosts.form.audioInputRate`, `adminModelCosts.form.audioInputHelp`.

## A model with no price of its own, and cached audio (2026-11-30)

- A `PROVIDER_FALLBACK` row carries ANOTHER model's rates (the stand-in billing uses). The edit dialog no longer fills
  them in: every rate field is empty, a note says the model has no price of its own, and the stand-in input and output
  rates appear as read-only text (`ModelCostStandInNotice`; each amount is isolated left-to-right for Arabic and
  Persian). The cost class stays pre-selected, because it is the class gating plan access now.
- For a stand-in or unpriced row, Publish stays disabled until both input and output are typed. Publishing them empty
  would pin an empty price as an admin override: the model is refused, and sync never refreshes it.
- New field "Cached audio input" (`cachedAudioInputPerMillionMicroUsd`), sent with every publish; empty is `null`.
  The table has no column for it.
- Copy: `adminModelCosts.form.{noOwnPrice,standInRates,cachedAudioInputRate,cachedAudioInputHelp}` (13 locales).

## Class of a first price (2026-12-30, ADR-344)

An unpriced model's class field reads "From the price". The lines it uses are on the settings page, routing service,
group "Access by price". Picking a class in the dialog overrides them for that model.
