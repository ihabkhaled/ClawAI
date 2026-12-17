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

## What a custom provider gets for free

https and public hosts only, the host resolved once and the connection pinned to a checked address, no redirects, a size cap,
JSON only, every field cut to a size and stripped of control characters, result links http(s) without a login, the key only in
the header or query the mapping names and in no error, log or answer, out of credit and rate limits turned into the signals
the search execution and the breaker already use (one provider out of credit never fails a search), and a strict mapping that
refuses unknown keys and the names that reach the prototype chain.

## Check before you finish

- `npx vitest run --root apps/claw-research-service src/modules/search` and the typecheck of the workspace.
- The pin spec still passes for the coded adapters.
- Nothing key-shaped in the mapping, the tests, the docs or the commit message.
