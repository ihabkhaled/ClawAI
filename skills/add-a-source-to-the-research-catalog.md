# Skill - add a source to the research catalogue

Use when Deep research should know one more public site (news, agency, forum, blog, official, reference), or when a
country is thin. Code: `apps/claw-research-service/src/modules/catalog/`. Admin screen: `/research/platforms`, section
"Source catalogue". Public pages only: no login, cookie, captcha solving, proxy or paywall bypass.

## One site, by hand

1. Admin opens the catalogue section, "Add a site": domain, type, countries (ISO codes, `ZZ` = world), languages,
   optional feed address. A label (state, mainstream, independent) is allowed only with the source that names it; with
   no source it stays "no label". Never guess an ownership label.
2. "Probe now" runs the site through the product's own fetch path (robots, SSRF guard, size cap) and stores a verdict.
3. Admin routes are `research/catalog/sources` (GET list, GET :id, GET :id/probes, POST, PATCH :id, DELETE :id,
   POST :id/probe, POST import). Admin role plus `RESEARCH_PROVIDERS_MANAGE`; every change writes an audit line
   (field names only, never values).

## Many sites (seed)

1. Add lines to the right file in `modules/catalog/constants/catalog-seed-<region>.constants.ts`. Format:
   `CC[,CC]|lang[,lang]|TYPE|domain[,domain]`. One row per domain; several country codes for a multi-country site.
2. Find candidates in a public directory (a country page of w3newspapers.com or world-newspapers.net, the Wikidata official-website property), never from memory, then run each one through the real fetch path (robots, SSRF guard, one home page): it must answer 200 with a page title, no parked or for-sale title, no gambling, adult, malware or extremist word, and no redirect to another site. Language comes from the page lang tag corrected by the title script. Probe the additions with the harness afterwards and report only what you ran.
   2b. Only real, public sites you have confirmed (open the site, or a search shows it). Never invent a domain. A thin
   country stays thin; list it in the slice report. Exclude only illegal or harmful sites.
3. To retire a seeded domain that was found hijacked, parked, for sale or gone, add it to `catalog-seed-switched-off.constants.ts`
   with a reason; the seeder switches it off only while an admin has not touched the row, and never deletes it. Doubtful (blocked,
   timeout) domains are never listed there. **A name is dead only when the apex AND the `www.` name are NXDOMAIN at two
   independent DNS services** (for example Cloudflare and Google DNS-over-HTTPS); a home resolver that fails once, or a name
   where only `www.` has an address, is alive. A page "under construction" is not parked. The probe tries `www.` once when the
   apex has no address. `catalog-seed-switch-off.constants.spec.ts` pins live outlets that were once wrongly listed.
   **Second vantage point:** a home connection sees timeouts, resets and bot walls that the production host does not (and the reverse). Before a DEAD, BLOCKED or doubtful domain goes on the list, re-probe it from the production host with `scripts/qa/deep-research-catalog/prod-host-probe.sh`, run from that folder: `{ cat prod-host-probe.sh; echo "xargs -P4 -I{} bash -c 'one {}' <<'LIST'"; cat domains.txt; echo LIST; } | ssh ClawAI 'bash -s'`. It only runs `dig` and `curl` (read-only, bot name, robots obeyed, 4 at a time, 15 s) and writes nothing on the host. A refusal (403, challenge, robots, 429) or a timeout from both places means alive: keep the row enabled. Switch off only on NXDOMAIN at both resolvers for apex and `www.`, or a parked, for-sale, hijacked or gambling page seen from both places; SERVFAIL is not NXDOMAIN. Then bump the two counts in `catalog-seed-switch-off.constants.spec.ts`.
   The boot seeder inserts what is missing by domain and never overwrites a row an admin edited. A seeded row is
   switched off by the admin, never deleted (it would return at the next boot). Rows start with no verdict.
4. `constants/__tests__/catalog-seed.constants.spec.ts` checks the format, unique domains and that every UN member
   code has rows.

## Verdicts from the probe tool

`node scripts/qa/deep-research-catalog-import.mjs --rows <rows.jsonl> --vantage dev|prod --api <url> --token-env <ENV NAME>`
posts the `dr-probe-harness` JSONL as JSON batches to the import route (only verdicts, routes, statuses and numbers,
never page text); the service scans that JSON through file-service before it reads it (rule 73) and refuses when the scanner is down. It updates known domains and reports unknown ones; it never creates a site. `--dry-run` prints the
batches. The token comes from the named environment variable and is never printed.

## Import, probe job, nightly probe, block list (admin screen)

- **Import:** paste or pick a JSON (`{"sites":[...]}`) or NDJSON file in the catalogue section. Preview (`dryRun`) writes and audits
  nothing, shows errors per line, and scans the bytes first (rule 73). Max 500 rows per request.
- **Probe job:** "Probe the catalogue" starts one run at a time (scope by country or type), runs in the worker through the
  normal polite fetch path, shows progress, can be cancelled. Numbers: `research.catalog.probeRun.*`.
- **Nightly probe:** `research.catalog.probeNightly.*`, off by default; probes the oldest rows once a day at the set UTC hour.
  Production runs it since 2026-12-22 with 500 sources a night (about 2 hours at concurrency 2), so about 7,170 sites are
  refreshed every 15 nights. A release raises host load by itself: do not read a load spike during a deploy as a leak.
- **Block a domain:** "Blocked from all reading" refuses the domain and subdomains in every reader, switches off its
  catalogue rows, purges cached pages, audited. Use it for removal requests.

## A new protocol reader

Add a pure function under `modules/catalog/utilities/` (function-only files), register it in
`managers/catalog-reader.manager.ts`, fetch only through `CatalogFetcherService` (it wraps `FetchService`), run any
XML through `isXmlSafeToRead` first, and test it with a small fixture plus hostile input (entity declaration, deep
nesting, cyclic JSON-LD, cut JSON).

## Rules that apply

Every limit is a registry setting (`research.catalog.*`, rule 76); web pages and feeds are hostile input; the admin text
lives in `apps/claw-frontend/src/lib/i18n/locales/research-catalog/` in all 13 languages (rule 20).
