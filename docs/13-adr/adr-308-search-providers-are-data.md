# ADR-308: Search providers are data: one mapped HTTP adapter, templates as rows, nothing deleted, nothing rewritten

- Status: Accepted (2026-12-13, owner answers; written 2026-12-17). **Built** (checked 2026-12-24). What follows is the text of the decision as written. The statements about
  today's code are checked; everything under "Decision" is the target.
- Extends: [ADR-157](adr-157-runtime-managed-connector-providers.md)'s pattern (provider definitions are rows with an
  adapter family) to research search providers. Feeds [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md).
- Companion: [ADR-309](adr-309-research-may-ask-a-paid-vendor-for-public-content.md).
- Rules: [rule 21](../../rules/21-security-and-secrets.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).

## Context

Checked in code on 2026-12-13 and again on 2026-12-17:

1. Search providers are rows in the research database (`SearchProvider`: unique name, kind, base URL, encrypted key,
   enabled, priority, status, `publicConfig` JSON, domain allow and block lists, timeout). Several rows of one kind are
   allowed.
2. `kind` is a database enum: `OLLAMA_WEB`, `TAVILY`, `SEARXNG`, `EXA`, `FIRECRAWL`, `BRAVE`, `SERPAPI`, `GENERIC_HTTP`.
   The adapter factory picks one coded adapter per kind. **`GENERIC_HTTP` is in the enum and the create form, but its
   adapter throws "not implemented" (HTTP 501)**: the door for custom providers exists and was never built.
3. The API has list, get, create, update (`PATCH`), delete and test; writes are admin only. The admin screen
   `/research/providers` lists, creates, deletes and tests, but **never calls the update route**, so a key, name,
   priority, timeout or on/off cannot be changed without deleting the row.
4. The kinds are repeated as static lists in code: the database enum, two TypeScript enums (service and frontend), the
   adapter switch, default URLs, score maps and labels. The SerpAPI adapter is fixed to the Google engine.
5. Deleting a provider also removes its search-run history.

Deep research ([ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md)) needs many search sources, some
of them new vendors whose HTTP shape differs only in a few field names. Adding each as code is slow, and the owner asked
for a small form that adds a provider with no code, with the old providers behaving the same on production.

## Decision

1. **One generic adapter, driven by the row.** `GENERIC_HTTP` gets its adapter. No new database enum value, so no enum
   migration. The row's `publicConfig.mapping` (versioned, validated strictly on save and on load) says: method and
   path; where the query goes; the names of the count, page, offset, country, language and freshness parameters; fixed
   extra parameters (for example an engine name); how the key is sent (a header name and scheme, or a query parameter
   name); the path to the results list and the field names for title, link, snippet and date; the paging style (page
   number, offset, or pages in one call), results per call and most pages; a health path with its smallest valid query;
   and which statuses mean out of credit, rate limited or retryable. The key itself stays only in the encrypted column.
2. **Templates are rows.** A new table of provider templates (seeded, admin-editable, not code) holds ready mappings.
   The simple form is: pick a template, name, key, and the engine when the template has several. An advanced section
   (folded) shows base URL, mapping, priority, timeout and domain lists. A new vendor later is one new template row.
   A **Duplicate** action copies a row, including its key, **on the server**, so one vendor key serves several engine
   rows and the key never goes back to the browser; a **vendor key** action fills every row of one vendor from one entry.
3. **Seeded templates and rows ship off.** Seeded provider rows have status "needs key" and are disabled; search skips a
   row with no key, so nothing changes on production until an admin pastes a key. The seed matches by name and only
   inserts what is missing. Each template carries a recorded sample reply as a test fixture, so "working" is proven by a
   test first and by one live call per row when the key is entered.
4. **Three adapter families cover the vendors we know:**
   - **Mapped HTTP** (decision 1): simple key-and-query result APIs.
   - **SerpAPI** (the existing coded adapter, kept): gains two optional per-row fields, `engine` and the name of the query
     parameter; missing fields mean Google and `q`, exactly as today.
   - **Actor run** (new): a start, wait, read-the-list flow for actor platforms. A row holds the actor name, an input
     template with query and limit placeholders, the output field map, a result cap and a money cap per run. A new actor
     is a new row. Actor rows are for Deep research only, because a run takes seconds to minutes.
5. **Old providers become dynamic without being touched.**
   - The seven coded adapters stay: they do things a mapping cannot (key borrowing, a search budget, special request
     bodies).
   - **No existing row is ever rewritten.** Ids, names, kinds, keys, `secretVersion` and `publicConfig` stay as they are.
     The only migration is additive (a new table, a new nullable `templateId` column).
   - A new route serves the **kinds catalogue** (label, default URL, fields, whether a key is needed). The frontend enum,
     default-URL map and labels are deleted and read from it.
   - Score maps and default URLs move to per-row fields whose defaults are today's values (rule 76).
   - **Proof before landing:** a test loads the row shape of every current kind and asserts the adapter sends the same
     request as before.
6. **Archive, never delete.** "Delete" on the list screen archives the row: it leaves every list and every search, and
   its search-run history stays. A deletion confirmation names what else uses the provider.
7. **The list screen gets edit:** name, key (write-only, shows only that one is stored), base URL, on or off, priority,
   timeout, domain lists and mapping; a test button that shows a fixed sentence and the first three results, never the
   raw reply; the shared table paging and search. Writes, and every new field beyond the secret-stripped list the
   composer already reads, are admin only.
8. **A provider row has a purpose,** `SEARCH` or `PLATFORM_READ`. `PLATFORM_READ` rows plug into the platform-content
   chain as one more step after our own server was refused and before "snippet only"
   ([ADR-309](adr-309-research-may-ask-a-paid-vendor-for-public-content.md)). They ship off, with a switch per platform.
9. **Safety (rules 21, 69, 73, 76).**
   - Base URL: https only, public host only, DNS pinned, no redirect to a private address; the same guard for the health
     path.
   - A reply has a size cap, is JSON only, is checked against a schema, and every field is hostile text because it
     reaches a model later. A vendor reply is a new byte path: each gets a row in
     [`context/upload-entry-points.md`](../../context/upload-entry-points.md) and an entry in the entry-point guard test
     with its scan site; file or media bytes, if a vendor ever returns them, go through ClamAV and the multi-check
     pipeline and are refused when the scanner is down.
   - The key never appears in `publicConfig`, a log or a reply; mapping text is checked for secret-shaped values on save.
   - A custom provider can never widen what a user may do. Create, edit and archive are audited admin actions.
   - An out-of-credit answer trips the row off and tells an admin; search falls to the next provider; no job fails
     because one vendor is empty.
   - Every number (timeouts, caps, results per call, money caps) is a registry setting or a per-row field.
10. **Priorities, not code, answer a vendor change.** A vendor that reprices, runs out of credit or disappears is handled
    by switching its row off or lowering its priority.

## Privacy and terms (added 2026-12-18)

1. **What leaves.** A search vendor receives the search words the job wrote (and, for a page read, one public link). It
   never receives a user id, an email address, a name, an account state or the question as typed by the user beyond the
   words of the query itself. A vendor key is write-only: never shown, logged or audited, and the form and the template
   rows hold no key.
2. **What comes back is hostile text.** A mapped reply is size-capped, schema-checked, and treated as page text for every
   later step (it can name any address and say anything). It never carries an instruction.
3. **What we keep from a reply.** Only the short excerpts and links a job needs, under ADR-307's retention. Nothing of a
   vendor reply is kept as a raw dump.
4. **A domain that asked to be left alone.** The admin block list (ADR-307 "Removal, built") is checked by the shared
   domain policy, so a result on a blocked domain is dropped from a vendor's answer exactly as it is dropped from a
   direct fetch.
5. **Terms.** Each vendor's terms are the owner's accepted risk (ADR-309 item 7). A template row records the vendor, its
   cost per call and its out-of-credit state; a change in a vendor's price or terms is handled by editing or archiving
   the row, never by deleting history.

## Rejected

- **A new enum value per vendor.** Each would be a migration and a code change.
- **Rewriting the old rows into the new shape.** The risk is production search; the old adapters keep working as they do.
- **One row that fans out to several engines.** One row per engine is simpler to cap and to switch off.
- **Hard delete.** It destroys the search history other screens read.
- **Exposing more of a row to non-admins.** Today any research user may read a secret-stripped list (id, name, kind,
  enabled) because the composer dropdown fills from it; that stays, and a new field (mapping, template, money cap) is
  admin only.

## Consequences

- A provider template, the form and the kinds route are new surface; each ships with tests, the no-change proof and a
  security pass on the real entry point (private-address URL, redirect, oversized reply, hostile snippet, key in
  mapping, non-admin write), local only.
- A new skill `skills/add-a-search-provider.md` and the research service guide describe the form and the template rows.
- The platform cost of a search source becomes visible per row in the cost ledger.
- The coded adapters are not removed; "fewer static names in code" is reached by deleting the duplicated lists, not the
  adapters.

## Note 2026-12-17: out of credit for every kind, DataForSEO, and what was dropped

- Every provider kind marks its row when its own vendor says it is out of credit (the vendor's documented answer, one table), tells the admins once and falls to the next provider; a marked row is rechecked by itself after `research.search.creditRecheckMinutes` (default 6 hours) and cleared by a healthy test call. The clear-credit button stays.
- The mapping gained two optional fields so DataForSEO could be seeded without code per vendor: `request.bodyShape` (`ARRAY`) and `errors.bodyCode`. Nothing else of a reply is trusted for them; a mapping without them behaves exactly as before.
- Seeded: DataForSEO Google, SerpAPI Pinterest. Fixed: Serpent News reads `results.articles`.
- **Dropped, on purpose:** Apify TikTok (the actor refuses a run whose money cap is under 0.50 USD) and Apify Reddit (the actor refused the trial input). Serpent already reads both; they are not built and not in the seed.
