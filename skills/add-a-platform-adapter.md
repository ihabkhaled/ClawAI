# Skill — add a platform to the chat link reader (platform adapter)

Use when chat should read one more platform's public post, video or page. Decision:
[ADR-275](../docs/13-adr/adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md) · policy:
[rule 50](../rules/50-agentic-research-loop-and-narration.md) item 3 and 8f · bytes:
[rule 73](../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) · code:
`apps/claw-research-service/src/modules/platform-content/`.

Public only: no login, cookie, captcha solving, paywall bypass, proxy or PO token. If the platform needs one, the
adapter answers `blocked`; it never works around it.

## Steps

1. **Find the public route first.** Prefer a documented API, oEmbed, RSS or a JSON endpoint over scraping HTML. Probe it
   from a datacenter-like address (not your home IP) and note the HTTP status, size and which fields come back.
2. **Write `match(url)` strict and pure.** No network, no state. Parse with `URL`, require https and the exact host
   (or `subdomainOf` for exactly one label before the apex), and validate every id or slug with a pattern. Tests must
   include lookalikes: `evil.com/<platform path>`, `<platform>.com.evil.com`, `evil<platform>.com`, `a.b.<apex>`, a
   userinfo URL, a non-https URL, an empty id, a path-traversal slug.
3. **Allow-list the host.** Add the exact host to the adapter's `hosts` and to `PLATFORM_API_FIXED_HOSTS`
   (`modules/platforms/constants/platform-api.constants.ts`), and to the registry spec so a host nobody listed fails
   a test. Never a wildcard; never a host built from user input.
4. **Write `read(match, ctx)`.** Fetch only through `ctx.fetchPublic` (it refuses a foreign host, caps the body, and
   scans before returning). Parse with a pure function that skips malformed fields and strips markup. Return a
   record with provenance `live`, or `blocked(reason, message)`.
5. **Pick the Blocked reason from the evidence**: `login-wall`, `captcha`, `rate-limited`, `forbidden`, `js-only`,
   `not-found`, `unavailable`. Messages are fixed text; never copy page text into one. A `scan-refused` is returned
   as is, never retried, never softened.
6. **Comments: at most 20, first public ones**, each cut to the comment limit (the service enforces both, but cut
   in the adapter too so the parser test shows it). Set `capabilities.comments` truthfully.
   **Transcripts**
   ([ADR-288](../docs/13-adr/adr-288-platform-adapters-read-the-captions-a-platform-publishes.md)): only a caption track
   the platform gives a signed-out visitor. Give `addTranscript(ctx, record, findTracks)`
   (`utilities/transcript.utility.ts`) a function that lists the tracks, add the caption file's exact host in both host
   lists, never ask for the captions of paid or restricted content, and set `capabilities.transcript` only after a real
   file was read.
7. **Put it in the right family file**, one of `video-oembed`, `social-api`, `forum-dev`, `blog-feed`, `misc-public`
   (`adapters/*.adapters.ts`; the name is `.adapters.ts` because lint forbids constants in `*.adapter.ts`). Edit the
   family file only, never `adapters/index.ts`. A specific adapter goes before a general one in the same list.
8. **Fixtures.** Capture a real public response once, strip anything personal (names beyond the public author,
   emails, tokens, cookies) and any secret-shaped string (rule: no secret-shaped fakes), keep it small. Add a
   hostile case (400 KB, unclosed tags) for an HTML parser (`hostile-parsers.spec.ts` style).
9. **Scan.** Nothing to add if you used `ctx.fetchPublic`. A new way to get bytes is a new entry point: rule 73,
   [`add-an-upload-path.md`](add-an-upload-path.md).
10. **Docs rows** (rule 63): the ADR-275 probe list if the platform is notable, the service guide section
    "Platform content adapters", the public page copy if it names platforms (never a count).
11. **Live probe before you call it done.** Run the adapter against one real public URL from a server-like address
    and record the result (clean, metadata only, or blocked and what the fallback gave). Production is never a
    test target for anything but the read of one public link.

## Do not

- Add a generic Open Graph or HTML fetch for an arbitrary host.
- Send a cookie, token, key, proxy or captcha solution.
- Add a second fetch path beside `ctx.fetchPublic`.
- Promise a platform works: say what the probe showed.

## Not this skill: a whole site, not one platform

A platform adapter reads ONE platform's single URL from a fixed host. To make Deep research start from a country's sites
(any news site, forum or agency), add the site to the research catalogue instead:
[add-a-source-to-the-research-catalog.md](add-a-source-to-the-research-catalog.md). The catalogue readers (feeds,
WordPress REST, Discourse, sitemaps, JSON-LD, ActivityPub, AT Protocol) are separate and never use `PLATFORM_API_FIXED_HOSTS`.
