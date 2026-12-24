# ADR-309: Research may ask a paid vendor for public content, after our own server, within money caps

- Status: Accepted (2026-12-13, owner decision; written 2026-12-17). **Built; a vendor stays off until an admin enters its key** (checked 2026-12-24). It ships off, one switch
  per platform, and nothing changes on production until an admin enters a vendor key and switches a platform on.
- Extends: [ADR-302](adr-302-highlight-paid-fetch-for-refused-youtube-links.md) (Highlight asks a paid fetch service
  for a YouTube link only after our own server was refused) from Highlight to research, and from one platform to many.
- Changes, in the one way item 3 says: [ADR-275](adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md)
  decision 2 ("no login, cookie, captcha solving, paywall bypass, proxy or PO token") and the "never go around" wording
  of [rule 50](../../rules/50-agentic-research-loop-and-narration.md) items 3, 8d and 8f. Everything those texts ban,
  except "a third party collects public content for us", stays banned.
- Companions: [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
  [ADR-308](adr-308-search-providers-are-data.md).
- Rules: [rule 21](../../rules/21-security-and-secrets.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md),
  [rule 76](../../rules/76-business-and-operational-numbers-are-registry-settings.md).

## Context

- Research reads public pages through `FetchService`. For login-walled social platforms our own server gets, at best,
  metadata and a search snippet: the 2026-12-06 live probe recorded in ADR-275 saw Facebook, Instagram, Threads and
  LinkedIn return metadata only, and Reddit, Quora, Rumble and others blocked from a datacenter address. YouTube
  transcripts are not read by research at all (ADR-275 notes they come from the live service).
- Deep research ([ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md)) is asked to cover "all
  platforms". Search engines find most public posts; reading them needs a route our server does not have.
- ADR-302 already accepted the pattern "our own attempt first, then a paid vendor" for one platform, with the vendor key
  held by the API role and sealed.
- **The owner decided on 2026-12-13:** paid collecting vendors are allowed on **all platforms, public content only**
  ("just reading of public content"). This reverses the owner's earlier answer of the same day, which had said no paid
  vendor for hard platforms.
- Both vendors' terms in use put the responsibility for the legality of the collected content on the customer, and one
  does not state how it collects. The platforms' own terms generally forbid automated collection.

## Decision

1. **A vendor may collect public content for us. Our own server always goes first.** The order is: our own read through
   `FetchService` or a platform adapter; then, only if that was refused, blocked or empty, a vendor row
   ([ADR-308](adr-308-search-providers-are-data.md), purpose `PLATFORM_READ` for reading a given link, or an actor-run
   row for keyword search inside a platform); then an archived copy; then the search snippet; then an honest "blocked".
   The vendor is asked **only when an admin switched that platform on and stored a key**. Keyword search inside a
   platform (actor-run rows) runs in Deep research jobs only, because a run takes seconds to minutes; a read of one public
   link (`PLATFORM_READ` rows) is one more step of the platform-content chain.
2. **What stays banned, without exception** (rule 50, ADR-275, ADR-302):
   - logging in to any platform, or any account of ours or the user's;
   - cookies, session tokens, PO tokens or any signed-in state, in a request or in a vendor input;
   - private profiles, private groups, direct messages, anything behind a follow or friend wall, and any vendor setting
     that would need one;
   - solving a captcha or any check, by us or by asking a vendor to do it on a page we know is behind one;
   - paywall bypass;
   - proxies, residential pools or any egress network of our own that hides who we are. (The paid vendor is a
     collecting service we ask for public content, not a proxy we operate. A vendor setting that supplies a user's
     cookie is never used.)
3. **Public content only, by construction.** A request names a public link, or search words. Reading a private link is
   refused before any vendor is asked. A reply that says a thing is private, removed or login-only is a "blocked" outcome
   and is never retried through another route. Our own server's reads keep the rules they have today (robots.txt for pages a search or crawl found, ADR-121); the
   vendor reads are a separate, owner-accepted route and are documented as such, not described as robots-compliant.
4. **Privacy.**
   - **A vendor receives only the search words or a public link.** Never a user id, email, name, thread text, the
     user's other messages, or a link the user did not make public. The query is vetted by the same code that vets every
     research query (no run of the user's private text, no secret).
   - Posts by real people are personal data. Only **short excerpts with the link** are stored, never a whole profile or a
     full page dump; they are kept for a retention setting and deleted with the job, with the account and on a removal
     request. A removal address is published.
   - Every vendor reply is hostile text: size cap, schema check, never executed, never an instruction to a model, scanned
     as a new byte path (rule 73; see ADR-308 decision 9).
   - A vendor reply is **labelled** in the result as a vendor copy, as an archived copy or a snippet already is.
5. **A per-platform off switch and money caps, all admin settings** (rule 76): one switch per platform (Facebook has its
   own and its own cap because it is the dearest), a money cap per job, a money cap per day, and the platform-wide daily
   job and monthly money caps that exist. A job that reaches its money cap stops asking vendors and continues with free
   sources. An out-of-credit answer trips that row off and tells an admin. The kill switch of ADR-307 turns all of it off.
6. **The key.** Held only as an encrypted provider-row secret in the research database, entered by an admin, write-only,
   never in `publicConfig`, a log, a test, a fixture or a document. The vendor's key in Highlight stays in Highlight; no
   secret is shared between services. Test fakes must not look like real keys.
7. **Terms and risk, accepted in writing.** On 2026-12-13 the owner accepted the risk that the vendors' terms and the
   platforms' terms put the legal exposure of this collection on us (the same position as ADR-272 item 8 and ADR-302). The
   mitigations are the ones in items 1 to 6, the per-platform off switch (a platform that objects is switched off at
   once), the removal address, and the rule that a vendor price, availability or terms change is a priority or switch
   change on a row, not a code change. This ADR is the record that the risk was a decision and not an oversight.
8. **The scope is research.** Highlight keeps ADR-302 as it is. Live is unchanged. The Gemini "grounding with Google
   Search" rule of ADR-228 is unaffected: Google reaches the pipeline through a search results API only.
9. **Wording change in the rules.** Rule 50 and ADR-275 keep every ban of item 2 and add that a collecting vendor for
   public content, as this ADR defines it, is not a second fetch path to be forbidden. ADR-275 carries a pointer here
   where its policy changed.

## Rejected

- **Our own proxies, cookies or login automation.** Breaks the bans of item 2 and puts account secrets on the server.
- **A vendor feature that signs in as a user or supplies a session.** Never.
- **One switch for all vendors.** A platform that objects or is too dear must be switchable alone.
- **Asking the vendor first because it is more reliable.** Our own read costs nothing and carries the strongest robots,
  SSRF and scan guarantees; the vendor is the fallback.
- **Official paid platform APIs now.** Kept as the documented alternative; the collecting vendors cover the same ground
  for less. They can replace a vendor row later with no code change.
- **Promising "all platforms" publicly.** The public page says "the public web, news in many languages, forums, blogs
  and public social posts" and names no vendor.

## Consequences

- Research gains readable public posts and transcripts on platforms our server cannot read, and keyword search inside
  platforms; it costs money per job, bounded by the caps above and measured in the cost ledger before any user is
  switched on.
- A platform or vendor can change or disappear; the row is switched off and the next route answers. No job fails for it.
- Production use needs the owner's go-ahead for any real test spend; security and abuse tests run on the local stack only.
- Rule 50 and ADR-275 gain the pointer; the autonomous research plan records the status; the research service guide gets
  the vendor chain and the per-platform switches when they are built.
