# ADR-275: Chat reads one public post, video or page from about 60 platforms as text, through adapters, public only

- Status: Accepted (2026-12-06, owner choice "Public only, say so"). Built in research-service (module
  `src/modules/platform-content`), tested on recorded fixtures and fakes plus a live probe of the public endpoints
  (below). The chat-service caller (through `MediaLinkManager`) is being written in the same change; until it lands the
  route has no caller. No full turn on a running stack, not deployed.
- Extends: [ADR-271](adr-271-chat-reads-and-watches-public-platform-links.md) (live-service keeps the video download and
  transcription path; this adds the text, metadata, caption and comment read) and
  [ADR-225](adr-225-research-platform-registry.md) (same host allow-list and shared HTTP path).
- Rules: [rule 50](../../rules/50-agentic-research-loop-and-narration.md) item 3 and 8f,
  [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) (entry-point row 21d in
  [`context/upload-entry-points.md`](../../context/upload-entry-points.md)).
- Skill: [`skills/add-a-platform-adapter.md`](../../skills/add-a-platform-adapter.md).
- **Policy changed in one way by [ADR-309](adr-309-research-may-ask-a-paid-vendor-for-public-content.md)** (decided
  2026-12-17, not built): decision 2 still bans login, cookie, captcha solving, paywall bypass, proxy and PO token, but a
  paid collecting vendor may read public content for research after our own read was refused, behind a per-platform
  switch. Nothing in this ADR's built code changes until that is built.

## Context

A user pastes a link to a post, video or page and asks about it. live-service reads only the video registry
(ADR-271); a text post, a forum thread, a blog article or a repository issue went to the general page fetch, which
gets a login wall, a script shell or a bot challenge on most social sites. The owner asked (2026-12-06) that chat read
**one** link from as many well-known platforms as possible, public content only, and say plainly when a platform
says no.

## Decision

1. **What is read.** One public post, video or page: title, author, date, caption or text, transcript or captions
   where the platform publishes them, image alt notes, and up to **20** public comments
   (`PLATFORM_CONTENT_MAX_COMMENTS`; the service cuts every adapter to it). The record carries a provenance
   `live | archived | snippet`. Nothing is stored; the record is returned as data and chat fences it as untrusted.
2. **Public only (owner decision 2026-12-06).** No login, cookie, captcha solving, paywall bypass, proxy or PO token
   (rule 50 item 3, ADR-225, ADR-271). A platform that blocks is answered as blocked.
3. **A block is said plainly, then softened honestly.** Reasons: `login-wall`, `captcha`, `rate-limited`,
   `forbidden`, `js-only`, `not-found`, `unsupported`, `unavailable`, `scan-refused`
   (`enums/platform-content-blocked-reason.enum.ts`). After a block, in order: a Wayback copy (`archived`), a search
   snippet through the research search (`snippet`), else an honest `BLOCKED` outcome naming the platform and the
   reason. `scan-refused` is final: no fallback (the same bytes would be refused, and a scanner that is down is not a
   reason to fetch more).
4. **Adapters.** `PlatformContentAdapter {id, hosts, capabilities, match(url), read(match, ctx)}`
   (`types/platform-content.types.ts`). `match` is pure and strict (no network, no state). Registered in
   `adapters/index.ts`, first match wins, in five family files that each have one owner: `video-oembed`,
   `social-api`, `forum-dev`, `blog-feed`, `misc-public` (`*.adapters.ts`). `PlatformContentService.read` picks the
   adapter, reads live inside one deadline (15 s default, 1 s to 30 s), and falls back after a block.
5. **One fetch path, a fixed allow-list.** An adapter reads only through `ctx.fetchPublic`, which refuses a host not
   in its own `hosts`, then uses the shared `platformApiGet`: https only, SSRF-checked and DNS-pinned, 1 MiB body cap,
   2 redirects each re-checked, a host on `PLATFORM_API_FIXED_HOSTS`. Per-user sites (`*.substack.com`,
   `*.tumblr.com`, `*.blogspot.com`) match with exactly **one** label before the apex (`subdomainOf`), so
   `a.b.substack.com`, `evilsubstack.com` and `medium.com.evil.com` are not platforms.
6. **Every body is scanned before it is parsed (rule 73).** `PlatformContentFetchService.fetchPublic` sends the bytes
   to file-service `/internal/files/scan` first; a scanner that is down or unsure gives `scan-refused`. Bytes are
   discarded after the read.
7. **Entry point.** `POST /internal/platform-content/read`, service token only, never routed by nginx (rule 68);
   the caller (chat-service) applies the plan gate. Outcomes: `OK`, `BLOCKED`, `UNSUPPORTED`, `DISABLED`.
8. **Switch.** `research_governance_config.platformContentEnabled` (default on; admin Research governance; a missing
   or unreadable value reads as on and is logged once). Off answers `DISABLED`. There is no per-adapter switch.
9. **Chat side (planned).** `MediaLinkManager` keeps asking live-service for a registry video (download and
   transcription stay there, ADR-271) and asks platform-content for text, metadata, captions and comments. A link
   neither knows falls back to the general page read. Chat applies the plan gate and fences the record as untrusted.

## What a live probe showed (2026-12-06, datacenter-like IP, 49 requests)

- **Clean and public:** YouTube, Vimeo, SoundCloud, Spotify, Flickr, Pinterest and Giphy oEmbed; Kick; Bilibili (with
  comments); Bluesky and Mastodon (with replies); Tumblr RSS; Medium RSS; Substack, dev.to, WordPress.com, Blogger
  (with comments); GitHub, GitLab, Stack Exchange, Hacker News, Lobsters, Wikipedia, Steam, Telegram `t.me/s`,
  Discord invites, Apple Podcasts, Goodreads, Archive.org.
- **Metadata only (a login wall or a script shell hides the rest):** Facebook, Instagram, Threads, LinkedIn, Twitch;
  TikTok oEmbed gives an embed and a thumbnail without title or author.
- **Blocked from this kind of address, so they use the fallback:** Reddit `.json` (403), Rumble and Quora (Cloudflare
  challenge), IMDb (202 empty bot challenge), Epic/Fortnite news (403), Hashnode (429); Dailymotion's API (403) was
  inconclusive. Never promise a platform count or that a given platform works: it depends on the platform's mood.

## Alternatives rejected

- **Proxy, cookie or headless-login scraping.** Breaks rule 50 item 3 and the platforms' terms, and puts account
  secrets on the server.
- **A generic Open Graph fetch for any host.** An open host list is an SSRF and scan-surface hole; one fixed
  allow-list keeps the review to a host name.
- **One file per platform named `*.adapter.ts` with constants.** Lint forbids constants in `*.adapter.ts`, so the
  family lists are `*.adapters.ts` files and platform constants live in `constants/`.
- **Counting the first page of comments only as "all".** The cap is the first 20 public comments, stated as such.

## Consequences and known gaps

- A platform changes its public markup or endpoint: its adapter returns `unavailable` or a thinner record until fixed;
  the live probe is repeated when one is added (skill).
- **No robots.txt check**: the calls are one read per link the user pasted, which is read whatever robots.txt says
  (ADR-121 addendum 5). They take the same per-site speed limit (2026-12-10); a full site answers `BLOCKED` /
  `rate-limited`. **No per-adapter kill switch**: only the one DB switch.
- The live read gets 60% of the deadline, so a platform that hangs still leaves time for the archived copy (2026-12-10).
- Transcripts: Vimeo, Dailymotion, Rutube, Bluesky, Wikimedia Commons, Internet Archive and Substack read the captions
  the platform publishes ([ADR-288](adr-288-platform-adapters-read-the-captions-a-platform-publishes.md), 2026-12-11).
  YouTube transcripts and captions still come from live-service (`capabilities.transcript` is false for it here).
- Warnings and block messages are fixed text; page text never reaches a warning or log.
- The web work log says both (2026-12-11): why a page could not be read (`blockedReason`) and that a read came from an
  archived copy or a search snippet (`provenance`), in 13 languages. A new value needs a web sentence too
  ([SSE and realtime](../05-frontend/sse-and-realtime.md), item 12).
- Deploy research-service before chat-service. An older research-service has no route, which chat treats as unavailable.
