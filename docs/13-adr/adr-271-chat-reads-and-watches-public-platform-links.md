# ADR-271: Chat reads public platform links, and downloads a video only when the answer needs it

- Status: Accepted (2026-12-04). Both sides built. chat-service is tested on fakes only; live-service through HTTP
  on fake tools, with its argument lists run once with real yt-dlp and ffmpeg on one public YouTube video. No full
  turn on a running stack, not deployed.
- Extended by: [ADR-320](adr-320-platform-audio-and-video-are-handed-back-behind-an-admin-switch.md) (2026-12-22): the user may
  also get the audio or video as a file.
- Amends: [ADR-243](adr-243-research-validation-and-media.md) (point 9) and
  [ADR-251](adr-251-research-transcribes-only-media-the-user-linked.md) (point 6, "never YouTube" and the other refused
  sites). Both are replaced **for links read by chat**, pasted or found by its search. research-service's own caption
  and speech-to-text code is unchanged.
- Rules: [rule 67](../../rules/67-turn-intent-is-semantic-keywords-are-only-the-fallback.md), [rule 69](../../rules/69-security-pass-on-every-change.md),
  [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).

## Context

The owner asked (2026-12-04) that a link in chat to a video, post or image on any platform in the registry be read and
analysed: captions, title and description, and when needed the video downloaded, transcribed and watched, with the code
Highlight Studio and Live already have.

## Decision

1. **Public content only.** No cookies, accounts, logins, proxies of anyone's, PO tokens or higher request rates. A
   platform that blocks the server is answered as blocked, and chat tells the user and suggests uploading the file.
2. **The platform registry is the whole list.** `POST /api/v1/internal/media-links/describe` and `/fetch` on
   live-service (`modules/media-links`, service token only, never routed by nginx) read only links the registry parses.
   Anything else is `UNSUPPORTED_LINK` before any network request, so chat keeps no host list. Only the canonical URL
   the registry built reaches yt-dlp.
3. **Reading text is cheap and always safe to try.** `describe` returns public metadata and captions and downloads no
   media. A written track in a preferred language wins, else the video's own speech; a platform's machine translation
   is never asked for. A caption file is scanned before it is parsed. A listed track that could not be read (too slow
   after one retry, refused by the platform, an empty run, or a scan refusal or no verdict) is **never** answered as
   "no captions", which would let chat pay for a download: the item fails with its code. It still carries the title and
   description (from the page read, never from the caption file) as an optional `description` with an empty
   transcript; chat gives them to the model with the reason in words and **never downloads or charges** for that item:
   not when pasted, found by search, followed up or asked about what is seen. Linking it again reads it again; an
   earlier read that worked, or a paid file, wins over such a copy. A caller or server that does not know the field
   behaves as for any failed item. An image or text post has no length, no captions and, at most, a title, description and a
   picture address, which only `fetch` downloads (scanned, rule 73).
4. **A model decides what to watch** (rule 67), in every language, never a keyword list. A decision that fails means
   the text is used and nothing is downloaded or charged.
5. **At most 2 pasted links and 1 search-found video are watched per message.** Videos found by chat's own web search
   are watched too, under that cap of one.
6. **The user pays.** `fetch` stores the video as the user's own file (`upload-internal`), and the existing
   uploaded-video pipeline transcribes it and reads its frames on the user's credit, within the plan's video length.
   The download has no price of its own. Chat asks for no download on a local-only turn or when the plan is unknown.
7. **Bounds on a download.** The length is read first: a live stream, an unknown length, or more than the caller's
   limit (never over 30 minutes) is refused before a byte of video arrives. At most 480p and 50 MB (file-service's own
   limit). Every downloaded file is scanned before ffmpeg or any parser opens it (rule 73); separate picture and sound
   are joined only after both are clean; file-service scans the result again. Temp files are removed in every path.
   A post with no video but a public picture is fetched the same way, as that one picture: https and a public-looking
   name only, every address of the host public and the connection pinned to it, at most 3 redirects each checked
   again, 10 MB, JPEG, PNG, GIF or WebP by its content, scanned before it is written or stored. The answer carries
   `durationSeconds: 0`, which means a picture. `maxDurationSeconds: 0` asks for a picture only: no video is ever
   downloaded for it.
8. **Abuse bounds.** Per user and UTC day: 200 links described, 20 videos or pictures fetched (counted in Redis; a counter that
   cannot be read refuses). At most 500 MB of link downloads is stored per user and day. Per replica: 8 describes
   and 3 downloads at once; per user 3 describes and 1 download, so two accounts cannot hold every slot. Describe
   answers within 27 s, fetch within 220 s. Storing starts only with its full 60 s left; a caller that hangs up
   stores nothing, and one that left while the file was being stored has it deleted.
9. **Every yt-dlp run goes through its own egress proxy** (public addresses only, bytes capped), with Highlight's
   safety flags. All text a stranger wrote is cleaned and capped (title 300, description 4,000, 30 tags, 3,000 cues and
   60,000 characters of captions); it stays untrusted and chat fences it.
10. **Kill switch:** the optional live-policy key `chatMediaLinksEnabled`. Absent means on; it is never seeded. An
    unreadable policy means off.

## Caller side (chat-service)

- **One place:** `MediaLinkManager.prepare`. It never throws, honours Stop and has 360 s for a whole turn. Normal chat
  calls it in the send's background path; Compare and the labs through `ChatContextGatewayManager`. Every search that
  runs later (Compare, Consensus and Escalation research, a promised search, search-first, a model's own `web_search`)
  goes through `withSearchLinks`, one at a time per thread. The coding agent is not covered.
- **Stored on the user message:** `metadata.mediaLinks`, and a downloaded file joins `metadata.fileIds`. So the
  existing attachment pipeline transcribes, looks and bills it, and a follow-up reads the stored text and file without
  asking the platform again. Editing the message drops what the new text no longer links.
- **Follow-ups:** a link the user sent that was only read is offered to the same decision again, and is downloaded when
  the new message needs it (same caps, plan check and billing). A video a web search found is never offered later.
- **One video, one paid download:** links are matched by the platform's canonical address; a copy holding the file is
  never replaced by a copy without it (`oneLinkPerVideo`, `keepingMediaLinks`); a Redis claim per thread and video
  (`MediaLinkClaimStore`) stops two quick sends downloading twice, and downloads nothing when Redis cannot answer.
- **Edited meanwhile:** after slow link or research work the message is read again; an edited or removed message is not
  written and not published.
- **Model input:** one `linked_media` block, fenced as untrusted, within a quarter of the input window, captions cut by
  relevance. A downloaded file's text is fenced the same way.
- **The watch decision** is a platform-paid planner call. No usable answer downloads nothing. Titles are JSON-encoded.
  At most one search video is watched per message, whichever search found it.
- **Pictures:** an item with no duration is offered to the same decision. A chosen picture is fetched and attached as
  an image: no video length limit, the attached-image rules for billing and for which models see it. Same caps. The
  fetch sends `maxDurationSeconds: 0`, "the picture only, never a video".
- **Plan:** a video needs a readable plan limit that covers its length. Local-only turns download nothing.
- **Narration:** `MEDIA_LINK_READ`, `DOWNLOADING`, `TRANSCRIBING`, `FAILED`, `SKIPPED`, `NO_TRANSCRIPT`; codes are
  translated by the web app. When only the captions failed, `FAILED` carries `captionsUnread` and the line says the
  title and description were used; a param, so an older web client keeps its failure sentence.
- **Times and language:** times are asked for only for timed material. The answer language is the latest message's; it
  is instructed, not enforced, so a model can still miss it.
- **Credit refusal:** file-service's ingestion state carries `creditRefusal` when credit refused a transcription. Chat
  writes its own work-log line and tells the model; the captions are then used.
- **Direct media-file links** stay research-service's (ADR-251). Compare and the labs now name a user's typed recording
  to it (`userMediaUrls`), which they did not before; a repair of a stored model answer names none.
- **Not covered:** a credit refusal of the frame helper (a model that cannot see) shows on the answer's delivery note,
  not in the work log. Adding credit does not transcribe an already downloaded video again.

## Consequences and limits

- Platforms that demand a sign-in answer as blocked (Reddit and Vimeo did on 2026-12-04). Where a platform gives no
  public text at all, the answer is `UNAVAILABLE`.
- yt-dlp 2026.10.26 could not solve YouTube's `n` challenge in the dev container; separate picture and sound formats
  were still delivered. No single-file 360p format was offered.
- A video that does not fit 50 MB at 480p is `TOO_LARGE`. yt-dlp skips it silently, so an empty successful download is
  read as too large.
- Only one picture of an image post is fetched. A carousel of videos is not a picture and is not downloaded. X photo
  posts give yt-dlp 2026.10.26 no picture address, so only their text is read. A video of unknown length is never
  replaced by its poster.
- A store that times out on our side may still have happened in file-service; its id is unknown, so it is not deleted.
  A deleted file's video pipeline may already have started.
- The daily caps count attempts, not successes. Concurrency is bounded per replica, the daily caps across replicas.
- The kill switch has no admin control: it is set through the policy API.
- Deploy live-service before chat-service. An older live-service has no route, which chat treats as unavailable.
