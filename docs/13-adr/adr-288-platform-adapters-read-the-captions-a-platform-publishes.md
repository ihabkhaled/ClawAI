# ADR-288: Platform adapters read the captions a platform publishes without a sign-in

- Status: Accepted (2026-12-11). Built in research-service (module `src/modules/platform-content`). Tested on fixtures,
  and each of the seven platforms was read once from a developer machine through the real fetch path with the scanner
  stubbed (below). Not tried from the production address, not deployed.
- Amends: [ADR-275](adr-275-chat-reads-one-public-platform-page-as-text-through-adapters.md) (closes its "no adapter reads
  transcripts" gap). YouTube stays with live-service ([ADR-271](adr-271-chat-reads-and-watches-public-platform-links.md)).
- Rules: [rule 50](../../rules/50-agentic-research-loop-and-narration.md) item 3,
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md) (entry-point row 21d).

## Context

ADR-275 promised "transcript or captions where the platform publishes them", and the record had the field, but no
adapter ever filled it: a question about what is said in a linked video was answered from its title and description.

## Decision

1. **Seven adapters read one published caption track** (WebVTT or SRT) and return it as the record's `transcript`
   (timed, sentence-sized lines, at most 2,000):

   | Platform          | Where the captions are listed                                                   | Caption file host                        |
   | ----------------- | ------------------------------------------------------------------------------- | ---------------------------------------- |
   | Vimeo             | the config its public embed player reads (`player.vimeo.com/video/<id>/config`) | `captions.vimeo.com`                     |
   | Dailymotion       | documented Data API `/video/<id>/subtitles`, no key                             | `static1.dmcdn.net`, `static2.dmcdn.net` |
   | Rutube            | the public player options (`/api/play/options/<id>/`)                           | `pic.rtbcdn.ru`                          |
   | Bluesky           | the video's public HLS playlist (subtitle rendition)                            | `video.bsky.app`                         |
   | Wikimedia Commons | public API `prop=videoinfo&viprop=timedtext`                                    | `commons.wikimedia.org`                  |
   | Internet Archive  | the item's public metadata (a `.vtt` or `.srt` file)                            | `archive.org`                            |
   | Substack          | the public post API (podcast episode or video)                                  | `substackcdn.com`                        |

2. **Same one fetch path.** Every list and file goes through `ctx.fetchPublic`: host on the adapter's list and on
   `PLATFORM_API_FIXED_HOSTS` (seven exact hosts added, no wildcard), https, SSRF check and DNS pinning, 2 redirects each
   re-checked, 1 MiB, the read's deadline, and a ClamAV scan before any parser. A caption address a platform sends that
   points elsewhere is never fetched. The per-site speed limit is still one turn per pasted link.
3. **Public only.** No key, cookie, token or sign-in. A Substack post that is not open to `everyone` never has its
   caption address asked for (the transcript is the paid content). An access-restricted or dark archive.org item and a
   `private` file are skipped.
4. **Captions are an extra.** No captions: the record is as before. A list or file that cannot be read: the record
   stays and a fixed warning says the transcript could not be read. A **scan refusal** still ends the whole read
   (rule 73). The one case that is not a refusal: the read's own deadline ran out while the scanner was answering, so
   the bytes are dropped unread and the record stays.
5. **One track:** written before automatic, then the spoken language when the platform says which, then English, then
   the platform's order. Warnings name the language (a checked code) and say when the captions are automatic or cut.

## Platforms with no transcript here, and why

- **YouTube:** the caption address needs a PO token (not allowed); live-service reads YouTube captions (ADR-271).
- **Bilibili:** its public player answer listed no subtitles on any video probed, and marks many `need_login_subtitle`.
- **TikTok:** captions are only inside the page's script data, on changing CDN hosts that an exact host list cannot
  cover. The adapter reads oEmbed only. The probed video listed none.
- **Podcast feeds and Apple Podcasts:** a feed's `<podcast:transcript>` points at any third-party host (seen:
  `f.prxu.org`), which the fixed host list refuses by design. Apple's own transcripts need a sign-in.
- **Spotify:** transcripts need a sign-in.
- **Facebook, Instagram, Threads, LinkedIn, X, Twitch:** a signed-out read gives metadata or the post text only.
- **Reddit, Rumble, Quora:** blocked from this kind of address (ADR-275 probe).
- **Kick, SoundCloud, Odysee, Mastodon, Telegram:** their adapters' public endpoints publish no caption track.
- **VK:** never fetched.
- Text platforms (forums, blogs other than Substack episodes, wikis, images) have nothing spoken to transcribe.

## What the live check showed (2026-12-11)

Each adapter read one real public link, 0.5 to 1.5 s each: Vimeo (5 lines), Dailymotion (5), Rutube (715, automatic,
Russian), Bluesky (84), Wikimedia Commons (76, `en-GB`), Internet Archive (8), Substack (627).

## Alternatives rejected

- **Speech-to-text on the media.** Costs money and downloads media; that is the watch path (ADR-271) and ADR-251.
- **Following any transcript address a feed names.** An open host list (ADR-275).
- **Reusing the research page caption reader.** It reads a `<track>` tag from a fetched page through `FetchService`;
  these platforms publish captions through their own APIs. Its VTT/SRT parser is reused.

## Consequences

- A video link can cost one to three more requests inside the same read budget.
- Vimeo, Rutube and Bluesky endpoints are what their public players use, not documented APIs: a change there shows as
  "the transcript could not be read", never as a failed read.
- Only `static1` and `static2` of Dailymotion's CDN are listed; another one shows as an unread transcript.
- archive.org served downloads directly in the check. If it redirects to a storage node, the hop is refused and the
  transcript is reported unread.
