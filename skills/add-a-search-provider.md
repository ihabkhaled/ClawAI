# Skill — Add a search provider (a vendor or a custom API)

**When you need this**: a new web-search vendor, a second row of a vendor already used (another engine, another account), or a
change to how a custom provider is described. Most vendors need no code: they are a `GENERIC_HTTP` row with a mapping.

**Related**: [`apps/claw-research-service/CLAUDE.md`](../apps/claw-research-service/CLAUDE.md) ·
[service guide, Custom search providers](../docs/04-backend/service-guide-research.md) ·
[`rules/21`](../rules/21-security-and-secrets.md) · [`rules/69`](../rules/69-security-pass-on-every-change.md) ·
[`rules/73`](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) ·
[`rules/76`](../rules/76-business-and-operational-numbers-are-registry-settings.md) ·
[`add-an-upload-path`](add-an-upload-path.md) · [`context/upload-entry-points.md`](../context/upload-entry-points.md) row 21f

## When NOT to use

- The vendor needs something a mapping cannot say: a signed request, a body that is not flat, a key borrowed from another
  service, a budget or a per-call extra (Ollama, SerpApi, Exa and Firecrawl are coded for these reasons). Then a coded adapter
  is right: copy `brave.adapter.ts`, keep every request through `assertSafeRequestUrl` and every reply through
  `readProviderRows`, and pin its request in `search-adapters-request-pin.spec.ts`.
- The thing to read is a page or a post, not a search: that is a platform reader, not a provider.
- The thing to read is a public social post, profile or link through a paid vendor (Serpent social endpoints, an Apify actor): that is a
  vendor read row, not a search row. See "Paid reads of public content" below.

## The order

1. **Read the vendor's own documentation**: auth (header name, scheme, or query parameter), the search path, the parameter names
   (query, count, country, language, freshness), how it pages, the shape of a reply, and which statuses mean out of credit,
   rate limited and retry. Do not guess a name.
2. **Write the mapping** (version 1; the schema is `search/schemas/generic-http-mapping.schema.ts`):
   - `request`: `method`, `path` under the base URL (no query, no `..`), `queryParam`, and only the optional parameters the
     vendor has. Constant extras (an engine, `safe=true`) go in `fixed`.
   - `auth`: `HEADER` with `name` (and `scheme` such as `Bearer`), `QUERY` with `name`, or `NONE`. **The key itself is never in
     the mapping**: it is entered in the key field and stored encrypted.
   - `response.itemsPath`: the dotted path to the list (`results.organic`, `articles`, `items`; an empty string when the reply
     is the list). `fields` name the title, link, snippet and date of one row. A dotted path names properties only; no
     expressions, brackets or functions.
   - `paging`: `NONE`, `PAGE` (the page number), `OFFSET` (how many to skip) or `PAGES_IN_ONE_CALL` (one request that names
     the page count). Set `perPage` to what one call really returns and `maxPages` to the most pages one search may take.
   - `errors` only when the vendor differs from the defaults (402 out of credit, 429 rate limited, 502/503/504 retry).
   - `health`: a path and the smallest valid query, when the search path is expensive or the vendor has a free status call.
3. **Create the row** (admin only): kind `GENERIC_HTTP`, a name, an `https://` base URL on a public host, the key in the key
   field, the mapping in `publicConfig.mapping`. The save is refused with `CONFIG_INVALID` for an invalid mapping, a non-public or
   non-https base URL, an encoded dot, slash or backslash (`%2e`, `%2f`, `%5c`) in a path, or anything key-shaped in the config (the message names the path and sends you to the key field).
4. **Test it** with the row's test button (`POST /research/search-providers/:id/test`): healthy needs a 2xx JSON reply. Then one
   real search through the local stack with the vendor's smallest paid call. Never against production without the owner.
5. **Numbers are row fields** (rule 76): `perPage`, `maxPages`, `countMax`, the row's timeout and priority. Do not add a constant
   for a vendor.
6. **Tests for a new reply shape** (`generic-http.adapter.spec.ts` has the pattern): a small made-up fixture of the vendor's
   reply, the rows read, one row with hostile text, one with a bad address. Fakes are never key-shaped (no `sk-`, `ghp_`, `AKIA`).
7. **The vendor's reply is a byte path** (rule 73): it is covered by the one row 21f in `context/upload-entry-points.md` and the
   guard entry for `generic-http.adapter.ts`. A new coded adapter that reads a reply adds its own row, with its cap.

## Paid reads of public content (ACTOR_RUN and PLATFORM_READ rows, ADR-309)

For Deep research jobs only; chat research can never reach them. Three signs keep them out of chat (`deepResearchOnly`, `purpose` not SEARCH, kind
ACTOR_RUN) and the save sets them from the row's shape.

1. **A mapped read** (`GENERIC_HTTP` with a `read` block naming the platform and what is read) or **an actor run** (kind `ACTOR_RUN` with an
   `actor` block: an allow-listed actor id, an input that holds `{{query}}` and `{{limit}}` as whole values, the field paths, the item limit and the
   money cap per run). Start from a template in `vendor-read/templates/platform-read-templates.ts`; every row is seeded OFF with no key.
2. **Public content only.** The save refuses cookie, session, token, password, login and private-profile keys anywhere in the config. The vendor gets
   only search words or a public link, never a user's bytes or the job id.
3. **Switches and money** are registry settings (`research.vendor*`): one switch per platform (default off), the money cap per job and per day, a
   separate pair for Facebook, results per platform, the run timeout. At a cap the step is skipped and the job goes on.
4. **Cost on every path.** A call returns its cost (the reported charge, the run cap for a failed run, the flat price for a timed-out mapped call, 0 when
   nothing was sent). The job books it once; the vendor-read module writes no ledger row.
5. **Tests**: copy `vendor-read/__tests__` (a recorded reply as a fixture, a hostile text, a refused credential key, success, failure and timeout cost, a
   cap, the platform switch off).
6. **Byte paths** are rows 21h and 21i of `context/upload-entry-points.md` and the guard entries for `actor-run.client.ts`, `mapped-read.client.ts`,
   `vendor-items.utility.ts` and `platform-read.service.ts`.

## What a custom provider gets for free

https and public hosts only, the host resolved once and the connection pinned to a checked address, no redirects, a size cap,
JSON only, every field cut to a size and stripped of control characters, result links http(s) without a login, the key only in
the header or query the mapping names and in no error, log or answer, out of credit and rate limits turned into the signals
the search execution and the breaker already use (one provider out of credit never fails a search), and a strict mapping that
refuses unknown keys and the names that reach the prototype chain.

## Prove a vendor row with Try and Test

- Add a safe public sample for a new `PlatformReadKind` in `vendor-read/constants/vendor-try-samples.constants.ts` (a famous account, video, post or topic; a link for a link read). The spec `try-sample.spec.ts` fails until every kind has one that passes the job-input checks.
- Try and Test go through the job's own read path under the admin cap (`research.vendorTryMaxChargeMicroUsd`, `research.vendorTryMaxItems`); an admin can type another sample in the Try panel.
- A mistake in an already seeded row is fixed by one entry in `search/seeds/search-provider-corrections.ts` (template slug, exact old value, new value), never by editing the seeder: the seeder never touches an existing row.

## Check before you finish

- `npx vitest run --root apps/claw-research-service src/modules/search` and the typecheck of the workspace.
- The pin spec still passes for the coded adapters.
- Nothing key-shaped in the mapping, the tests, the docs or the commit message.

## Out of credit, recovery and the vendor's own words (2026-12-17)

- A coded kind: add the vendor's documented out-of-credit answer (status, and a body word when the status is shared with a speed limit) to `OUT_OF_CREDIT_RULES` in `provider-out-of-credit.utility.ts`, throw `failedSearchError(kind, label, response)` for a non-2xx answer, and add the case to `search-adapters-out-of-credit.spec.ts`. Quote the page you read.
- A mapped row: the `errors` block lists the statuses; a vendor that answers 200 and says it inside the reply uses `errors.bodyCode` (path, `outOfCredit`, `rateLimited`). A POST that wants its parameters inside a JSON array uses `request.bodyShape: 'ARRAY'`.
- Every template ships a recorded-shape fixture and a mapping test (`seeds/__tests__/vendor-reply.fixtures.ts`, `search-template-fixtures.spec.ts`); a guard fails when a seeded template has none. Take the shape from a real reply, and check the list path (Serpent News is under `results.articles`).
- A row marked out of credit is rechecked by itself every `research.search.creditRecheckMinutes`; do not add a second timer.

## Before you call a paid row done

1. One small live call with the vendor key. A success status with no rows or no text is a failure; so is a
   success status whose body holds an error: read rows with `readProviderRows` and health with `healthOfReply`, and add
   the vendor to `provider-ok-status-errors.spec.ts`.
2. Store a price: `costMicroUsdPerCall` on the row, or the kind in the governance `unitCosts.search`. With
   neither, the job and plan money caps count the call as nothing.
3. Say whether its hits carry page text (`pageText`): Deep research counts that as a read
   (`research.useProviderContent`).
