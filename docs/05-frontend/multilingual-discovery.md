# Multilingual discovery: SEO, sitemaps and RSS

ClawAI exposes human-facing routes under a canonical locale prefix while
keeping framework, API and provider-callback routes locale-neutral. Supported
URL locales are `en`, `ar`, `de`, `es`, `fr`, `hi`, `it`, `pt`, `ru`, `ja`,
`th`, `fa`, and `zh`.

`zh` maps to `zh-Hans` in HTML and hreflang metadata. Arabic and Persian render
RTL. Middleware validates the first segment and stamps `x-claw-locale`; the
server layout uses that value for first-response `lang` and `dir`. Preferences
and local storage never override a locale already present in the URL.

## Route contract

- Human pages: `/{locale}/...`
- Comparison cluster: `/{locale}/compare` and `/{locale}/compare/{rival}`
- Public shares: `/{contentLocale}/share/chat/{publicShareId}`
- Public Threads: `/{contentLocale}/threads/{slug}` and
  `/{locale}/threads/discover`
- Sitemap index: `/sitemap.xml`
- Child sitemaps: `/sitemaps/{locale}/pages-{chunk}.xml`,
  `/sitemaps/{locale}/chats-{chunk}.xml`, and
  `/sitemaps/{locale}/threads-{chunk}.xml` (Threads whose content language is
  `{locale}`, URLs `/{locale}/threads/{slug}`), and
  `/sitemaps/{locale}/all-threads-{chunk}.xml` (every published public Thread in
  any content language, every URL under the app locale `/{locale}/threads/{slug}`;
  [ADR-182](../13-adr/adr-182-all-threads-sitemaps-list-every-language-under-each-app-locale.md))
- Per-locale RSS: `/{locale}/feed.xml`, `/{locale}/feeds/topics.xml`, and
  `/{locale}/feeds/chats.xml`
- Global RSS: `/rss.xml`
- Assistant site map: `/llms.txt`
- Locale-neutral: `/api/*`, `/robots.txt`, `/sitemap.xml`, `/sitemaps/*`,
  `/rss.xml`, `/llms.txt`, icons, the web manifest, and externally configured
  callbacks

A GET/HEAD for a private path with no locale (every in-app `router.push` and
`<Link>`, and old bookmarks) gets a temporary (307) redirect to the language in
the `claw-locale` cookie, which every locale-prefixed page sets, else English,
with the path and query intact. It is temporary on purpose: a browser keeps a
permanent redirect and would ignore a later language change. Before 2026-12-11
it always went to English, so starting a chat in Arabic left the reader on an
English, left-to-right page. Registered public pages are served in English
without a redirect. API calls, mutations and callbacks do not pass through
locale redirects. Canonical URLs come only from validated `SITE_URL`, never
request host headers.

## Publication and indexing

`PUBLIC_CONTENT_DEFINITIONS` is the discovery source of truth. A logical page
owns a `locales` map. A localized URL is indexable only when:

1. the logical page is `PUBLISHED`;
2. localized metadata exists;
3. its review status is `REVIEWED`; and
4. its indexability is `INDEXABLE`.

English fallback text never makes an untranslated locale indexable. The
metadata builder emits canonicals, reviewed-only reciprocal language
alternates, `x-default`, Open Graph locales, Twitter metadata and fail-closed
robots directives from the same registry.

Chat indexing is independent of advertising. Discovery requires an active,
approved `PUBLIC_INDEXED` snapshot with `indexEligible=true`; `adsEligible`
does not participate in the sitemap/RSS query. `PUBLIC_UNLISTED`, rejected,
revoked and deleted snapshots never appear. A share appears only under its
stored `contentLocale`.

## The two kinds of feed

The per-locale feeds take their language from the `x-claw-locale` header the
middleware stamps, so `/feed.xml` answers "what is new in this language". A
reader who subscribes to one of them receives exactly one of the thirteen and
never learns the others exist.

`/rss.xml` is the opposite trade and exists for the crawler rather than the
reader: one fixed URL, no negotiation, every **feed-eligible** registry page in
every locale plus every public chat share, newest first. "Feed-eligible" is
narrower than "indexable" — see the next section; a page a subscriber would
not consider news (the cookie policy, the contact page) is indexable and in the
sitemap but never in a feed. Because RSS 2.0 carries a single `<language>` per
channel, each item declares its own through Dublin Core (`xmlns:dc`,
`<dc:language>`) — the channel value names the default locale only. It is
capped at `RSS_GLOBAL_MAX_ITEMS`, and pages are placed ahead of chats in the
merge before the cap is applied — pages are the small, bounded half (13 locales
× feed-eligible page count) and chats are the unbounded half (up to 100 per
locale), so if anything must be dropped it is the side that can regrow, not the
durable indexable pages. See `constants/seo-discovery.constants.ts` for the
exact arithmetic, which is derived from the registry rather than hand-counted
and will drift if read from here instead.

Both are advertised from every public page's metadata as
`alternates.types['application/rss+xml']`, so a crawler landing on any single
localized page can reach the global feed.

One locale's chat feed failing degrades `/rss.xml` rather than emptying it: the
other twelve locales and every registry page still ship, and the response
carries `X-Claw-Discovery-Degraded: chat-feed-unavailable` with the short CDN
TTL.

## Who is invited to crawl

`robots.txt` is generated from the content registry, and since ADR-072 it emits
four groups rather than one: the wildcard, plus one per named list in
`crawler-policy.constants.ts` — classic web search, AI answer engines, AI
training crawlers.

**Every group is built from the same `allow`/`disallow` pair.** This is not
tidiness. A `robots.txt` group naming a user agent is read _instead of_
`User-agent: *`, never in addition to it, so a named group that omitted the
private prefixes would hand that specific bot the portal routes the wildcard
group withholds. `robots.test.ts` asserts the disallow list appears in every
group for exactly that reason.

The split into three lists exists because the three things a bot can do with a
page are three decisions: index it for a results list, fetch it to ground a live
answer, add it to a training corpus. Today all three are allowed. Changing one is
a one-array edit with the reasoning already written down in ADR-072.

For ChatGPT Search, Claude, Perplexity and Copilot there is no submission form of
any kind. Being fetchable is the entire opt-in, which makes
`AI_ANSWER_ENGINE_CRAWLERS` the load-bearing list: `OAI-SearchBot`,
`Claude-SearchBot`, `PerplexityBot` and the on-demand `*-User` agents that fetch a
URL because somebody asked an assistant about it right now. `Google-Extended` and
`Applebot-Extended` are not crawlers at all — they are read only as permission
flags for Gemini and Apple Intelligence grounding.

## `/llms.txt`

One plain-text map of the public site, generated from the registry: the product
pages, the comparisons, the legal pages, and the machine-readable indexes. It is
locale-neutral like `/rss.xml`, and it 404s on a non-canonical deployment like
everything else here.

It is a convenience, not a standard anyone must honour, and it carries no URL the
sitemap does not already carry. It is offered because nothing in it is authored:
a page that is unpublished or de-indexed leaves the file in the same edit, so it
cannot become a hand-maintained list of 404s.

## `/.well-known/security.txt`

RFC 9116 (2026-11-29): where a security researcher reports a problem. `Contact` is the
deployment's own `/contact` page, so no email address is published; `Expires` is 180 days from the
request, so the file never goes stale; built from `SITE_URL` and 404 on a non-canonical
deployment, like `/llms.txt`. Route: `app/.well-known/security.txt/route.ts`. The proxy skips it
(its path has a dot) and the nginx dotfile rule allows `/.well-known/`.

## The comparison cluster

`/compare` plus five `/compare/{rival}` pages, in the registry like any other
public page and therefore in every sitemap, feed and `llms.txt` automatically.

Three things about them are load-bearing rather than editorial:

- **Fixed axes.** Every rival is scored on the same eight `ComparisonDimension`
  values in the same order. Different axes per competitor would make two pages
  unreadable side by side — for a person and for a model summarising them.
- **Structured data claims only what the page is.** `WebPage` + `BreadcrumbList`
  - `FAQPage` in one `@graph`, generated from the same arrays the page renders.
    No `Review`, no `AggregateRating`, no `Product` comparison: a verdict invented
    by the vendor about its own competitors is the fabricated-review case that gets
    markup ignored and pages demoted. A test asserts those types never appear.
- **Really translated.** `getIndexablePagesForLocale` cannot tell what language a
  body is written in, so it will put `/ja/compare/chatgpt` in the Japanese
  sitemap regardless. `public-comparison-content.test.ts` compares each locale's
  prose against the English and fails when they match.

`COMPARISON_REVIEW_DATE` is printed on the page, emitted as `dateModified`, and
used as `lastReviewed` for those six registry entries only. Move it when the
claims have actually been re-checked against each vendor's documentation, never
as part of an unrelated edit — these are five products that change monthly, and a
stale page that looks current is the failure mode.

## Reading the documents in a browser

Chrome 151 removed the built-in XML pretty-printer, so a sitemap or feed opened
in the address bar renders as one run-together wall of text — valid XML that
reads as a corrupt file. Every discovery document therefore carries
`<?xml-stylesheet type="text/xsl" href="/discovery.xsl"?>`, and `/discovery.xsl`
renders `sitemapindex`, `urlset` and `rss` as a table. Parsers ignore the
instruction, so nothing changes for a crawler; Google explicitly supports styled
sitemaps.

The feeds need one more step: Chrome shows any `application/rss+xml` response as
source and never applies a stylesheet to it. Feed responses therefore pick their
content type from `Accept` — `application/rss+xml` for a reader,
`application/xml` for a browser navigation — and carry `Vary: Accept` so a
shared cache cannot hand one the other's answer. The bytes are identical.

`/sitemap.xml` is an index, not a page list: it points at
`/sitemaps/{locale}/pages-{chunk}.xml` and `/sitemaps/{locale}/chats-{chunk}.xml`,
and those children hold the actual URLs. That is the sitemap protocol's own
structure for multi-section sites, and it is what keeps each document inside
Google's 50,000-URL limit.

## What "readable by Google" is held to

`sitemap-google-readability.test.ts` asserts the rules Google applies when it
reads a sitemap, against the generated documents rather than a description of
them:

- the sitemap protocol namespace on both document kinds;
- an index that points only at url sets, never at another index;
- absolute URLs, all on the sitemap's own host;
- `lastmod` as a W3C datetime;
- every hreflang cluster carrying a self-reference and an `x-default`;
- no URL that `robots.txt` disallows;
- 50,000 URLs and 50 MB per document as hard ceilings;
- `404` for an unknown locale or document, and for a chunk past the end, never
  an empty but successful urlset — the index can point at a chunk that has since
  shrunk away, so an out-of-range request is reachable in production and must
  read as "gone", not as "healthy and empty";
- the chat half held to the same rules as the pages half, not assumed to inherit
  them.

## Scale and privacy

Chat sitemap pagination uses an opaque keyset cursor containing `updatedAt` and
the stable row id. Child sitemap chunks are capped at 40,000 URLs, and the index
derives the chunk list for both halves from live counts — the page half is not
assumed to fit in one document. RSS requests
are capped at 100 current items and expose only title, sanitized description,
public share id, locale and publication timestamps. Transcripts, owner ids,
thread ids, private message ids, tokens, costs and internal metadata never
enter a feed.

Public share HTML/API remains `no-store`; revocation therefore stops page
access immediately. Discovery XML uses a short CDN TTL. A stale sitemap entry
may remain discoverable for at most its cache window, but it cannot make a
revoked conversation resolve.

If chat discovery is unavailable:

- static page sitemaps and topic RSS continue normally;
- chat-only RSS returns `503`, `Retry-After: 30`, and `Cache-Control: no-store`;
- combined RSS temporarily omits chats, uses a 30-second CDN TTL, and returns
  `X-Claw-Discovery-Degraded: chat-feed-unavailable`.

## Deployment configuration

Frontend server runtime:

- `SITE_URL`: canonical HTTPS bare origin; unset/invalid/preview means global
  noindex.
- `CHAT_SERVICE_URL`: private chat-service origin used only by server code.
- `INTER_SERVICE_AUTH_TOKEN`: service credential for protected internal
  sitemap/count/RSS endpoints.

Chat service:

- `PUBLIC_SITE_URL`: canonical public origin used for share URLs.
- `INTER_SERVICE_AUTH_TOKEN`: must match the frontend/server caller.

Do not expose either internal variable with a `NEXT_PUBLIC_` prefix. Rotate the
service token by updating callers and the chat service in one deployment.

## Incident: a chat was indexed accidentally

1. Revoke the share immediately. Confirm the public URL returns the uniform
   404 and `Cache-Control: no-store`.
2. Confirm it is absent from internal sitemap and RSS results using its locale,
   without logging the public id or content.
3. Purge discovery CDN paths when supported; otherwise wait no longer than the
   documented sitemap/RSS TTL.
4. Submit the canonical URL through the search provider's temporary-removal
   tool, then request recrawl of `/sitemap.xml`.
5. Rotate any exposed credential and follow the security incident process if
   the snapshot contained secret or personal data.
6. Preserve only non-content audit evidence: timestamps, share database id,
   state transitions and remediation actions.

## Threads public discovery

Threads is a separate live source. A publication stores the owner's selected
locale, and only a published owner-approved revision that passes safety and
index-eligibility checks is returned by public detail, discovery, sitemap, and
feed APIs. Public list fields omit owner and publication IDs. `/threads/discover`
is registered as localized content and server-renders title/excerpt links to
canonical `/{contentLocale}/threads/{slug}` routes.

Threads sitemap chunks contain at most 10,000 URLs. The `all-threads-N.xml` family
is a discovery aid, not a duplicate: a Thread opened under a foreign app locale
renders with the UI in that locale and the article in its own `lang`/`dir`, and its
`<link rel=canonical>` and hreflang stay on the content-language URL. The index lists
the family for every locale as soon as one Thread of any language exists (one count,
`scope=all`, chunked by the same page size). Slugs are one percent-encoded segment,
`&` is XML-escaped. RSS/Atom feed builders add
approved Threads independently of the chat-share lockdown; the lockdown still
excludes chats from their sitemap and feeds. Revoke a Thread by unpublishing it,
then confirm it disappears from detail, discovery, RSS, and subsequent sitemap
responses. Feed API failure degrades feed caching and never fabricates entries.

## Verification

Run frontend typecheck, lint, Vitest and production build gates. Validate XML
routes with crawler tests and inspect a first server response for `lang`, `dir`,
canonical, hreflang and robots. Preview deployments must emit `Disallow: /`.
Rebuild generated knowledge and inventory after route, documentation or test
changes.

## Translated Threads (ADR-217)

Every published Thread is machine-translated into all 13 app languages by a worker in threads-service. A reader picks the Thread's language with the dropdown on the Thread; only `?lang=<language>` changes, so the app language, comments and reactions stay as they are. Each translation is its own page at `/<language>/threads/<slug>?lang=<language>`, canonical to itself, with every language listed as an `hreflang` alternate and `x-default` on the written language. The sitemap index lists `/sitemaps/<language>/translated-threads-N.xml` only for languages that have translations (10,000 URLs per chunk, same as the other Threads families). A copy is shown only while it matches the revision being served; after an edit or republish the page falls back to the written language until the worker has rebuilt it.
