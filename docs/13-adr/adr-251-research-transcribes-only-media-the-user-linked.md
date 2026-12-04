# ADR-251: Research transcribes only audio and video the user linked, at the platform's cost, inside hard caps

Status: Accepted (2026-12-01) · Research engine B6, the speech-to-text part left open by
[ADR-243](adr-243-research-validation-and-media.md) · Builds on
[ADR-248](adr-248-research-bounds-are-enforced-where-the-run-happens.md) (budgets and ledger),
[ADR-239](adr-239-code-decides-which-addresses-research-may-open.md) (which addresses research may open) and
[ADR-245](adr-245-pinned-outbound-requests.md) (pinned requests).

Amended (2026-12-04): point 6's refused sites bind research-service's own download only. **Chat** reads and may
watch public platform links through live-service ([ADR-271](adr-271-chat-reads-and-watches-public-platform-links.md)).

## Context

ADR-243 shipped caption files but no speech-to-text, because
[plan §6](../implementation/autonomous-research-engine-plan.md) allows speech-to-text only on media the user explicitly
provides, and because it needed a transcription seam, a cost cap and a decision on who pays.

Two facts shaped the design:

- research-service cannot tell where an address in `intent` came from. A crawl intent has the planner's proven addresses
  appended (ADR-239), and "proven" includes addresses a search returned. Reading `intent` alone would let research
  transcribe media it found itself.
- file-service had a user-billed read (`/files/transcribe-text`) and a platform-paid chunk route capped at 30 s and
  2 MB. Neither fits.

## Decision

1. **Only the caller who knows what the user typed can name a recording.** New optional request field
   `userMediaUrls` (at most 4). chat-service fills it with `userTypedMediaUrls(<the user's own message>)`: direct
   `mp3 m4a wav ogg flac aac webm mp4 mov mkv` links. research-service transcribes an address only when it is in that
   field **and** written in `intent` **and** is a direct media file. No field means no transcription (fail closed), so
   Threads, background jobs and any older caller are unchanged. Search hits and page links never reach this code.
2. **Attached files are not this feature.** An attached recording is already transcribed by the attachment pipeline
   with the user's own credit, and research reads the chat context (ADR-226). Nothing changed there.
3. **The platform pays. The user is charged nothing new** (plan §8.2: the platform absorbs research calls within a
   per-plan budget). No PAYG hold, wallet or token charge exists on this path. The download is one `WEB_FETCH` unit of
   the plan's existing page allowance, consumed only when the file arrived.
4. **A new per-plan allowance, in the database:** `research_plan_limits.monthlyMediaMinutes` (minutes of linked media
   per user per UTC month) and the switch `research_governance_config.mediaTranscriptionEnabled`, both on the research
   budgets page. Starting values, chosen by this change and not by the owner: Free 0, Starter 10, Plus 30, Pro 60,
   Team 90, Scale 120. A plan with no row gets 0. Free is 0 so that pasting a link is never a free replacement for the
   paid attachment transcription. An admin has no monthly minutes bound but keeps every other cap.
   **Amended 2026-12-02 (owner decision):** every plan gets 20 more minutes, so Free 20, Starter 30, Plus 50, Pro 80,
   Team 110, Scale 140; a free user can now try it. The owner accepted that Free is no longer 0. Migration
   `20261202090000_research_media_minutes_owner_values` moves only rows still holding the old starting value; an
   admin's edit stays. The hard caps of item 5 (including $1 per UTC day for all users together) are unchanged.
5. **Hard caps** (code constants, not settings): 1 recording per run; 20 MB downloaded (12 MB for audio sent to a
   provider); 10 minutes; $0.15 per recording; $1 per UTC day for all users together. A plan's monthly money budget
   (ADR-248) applies too. The reservation is written under a platform-wide advisory lock before anything is downloaded.
6. **Download:** one plain pinned GET (`followRedirectsSafely` + `pinnedFetch`). Never the page fetch chain: no TLS
   impersonation, headless browser, reader proxy, sidecar or archive. Before **every** hop: refused sites (YouTube and
   Google video hosts, Vimeo, TikTok, Instagram, Facebook, X, Twitch, SoundCloud, Spotify, Netflix, Dailymotion,
   Reddit), the operator's domain policy, robots.txt (unreachable = refused) and the SSRF guard. 401, 403, 429, 451
   and 503 are a refusal; nothing is tried another way. The content type must be audio, video or a generic binary type.
7. **file-service does the transcription** (`POST /internal/files/transcribe-media`, service token only, not routed by
   nginx). It adds no provider: it reuses the ranked walk (`platformPaid`), ffmpeg audio-track extraction and the video
   path's timestamped instruction. It measures the length before any provider call (unmeasurable = refused), and asks
   no model whose worst case, with the walk's one retry, passes the caller's money cap. A model with no readable price
   never fits. The free local model, when present, is the fallback.
8. **Time.** Transcription starts beside the search. A search-family run waits for it only until 3 s before the 52 s
   work deadline of ADR-248. A crawl waits up to 150 s, because chat waits 300 s for a crawl. A transcript that misses
   the wait gives a plain note. The call then finishes, is recorded, and is cached for that user for one hour, so the
   next ask gets it without paying again. Rounds of one turn join the running job.
9. **Evidence.** One source per recording: `[m:ss]` lines, `media.kind = "speech"` with timed segments, so a claim
   quoted from it carries `timestampSec` exactly like captions. It is fenced as untrusted web text like every source.
   Warnings, which chat prints outside the fence, hold fixed sentences, the host name and numbers only.
10. **Money records.** `research_media_transcriptions` (one row per job: held and used seconds, cost, provider, model;
    never an address or text; kept 400 days). The run's `research_cost_entries` row gains `mediaSeconds`, and the
    provider's cost is added to `costMicroUsd`, so it shows in the cost views and counts against a money budget. It is
    the rate-card **estimate** file-service computes, not an invoice. Exactly one side books it: research-service when
    it receives the reply; file-service (`transcription_platform_costs`, surface `RESEARCH_MEDIA`) only when the reply
    could not be written. When research-service gets no answer, the whole hold counts against the minutes and the daily
    cap with `costKnown = false`, and nothing is added to the ledger.

## Rejected

- **Reading `intent` for media links** without a new field: it would transcribe planner-appended addresses.
- **Charging the user** at the attachment or read price: pasting a link in a research turn is not consent to a charge.
- **The user-billed read route**, or raising the chunk route's 30 s cap.
- **Cutting a long recording to its first 10 minutes:** it would download and bill for a partial answer the user did
  not ask for. It is refused with a note that points to attaching the file.

## Consequences and limits

- Only direct file links work. A watch page, a podcast page or a player is read as a web page, as before.
- Gemini's `[mm:ss]` times are the model's own and can be a few seconds off; OpenAI's segment times are measured.
- An automatic transcript can be wrong. In the live check the paid model wrote the last word of a public-domain NASA
  clip as "America" instead of "mankind"; the free local model got that word right and another one wrong. The note on
  the answer says it is automatic and can contain mistakes.
- The refused-site list is a list. A site not on it is still bound by robots.txt and its own refusals.
- The caps are per replica for concurrency (file-service reads 2 recordings at once) and exact for money and minutes.
- A job whose process dies keeps its hold for 15 minutes, then stops counting.
- Deploy order: research-service migration `20261201170000_research_media_speech` applies at start; deploy
  **file-service first**, then research-service, then chat-service. Any other order only means no transcription.
