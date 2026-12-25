# Video, Voice, Music and Vendor Tools in Chat — Product Specification

Status on 2026-12-24 (v1.334.1): read aloud, pictures, single video clips, music and videos of several scenes are live for users.
Read aloud (Grok, Google), pictures, clips and multi-scene videos (filmed and drawn, with a voice) were tried with real vendors;
the ElevenLabs voice (through OpenRouter) followed on 2026-12-25. Vendor web search and code tools are on for paid plans and are proven live only with an OpenAI model
(2026-12-24); the Gemini code tool is not reliable yet, and Grok and Claude were not tried.
`media.video.projectsEnabled` and `file.compose.enabled` are on in production (their seeds stay off) and the public page
`/features/video-in-chat` is launched in code (it reaches the site with the next release).
Earlier the same day (v1.334.0), history: videos of several scenes were OFF, one drawn video had passed a live test and the filmed one
was refused for its price lookup (fixed in 74d454a464).

Decisions: [ADR-329](../13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md) (its "Change of decision" records the per-step money) and
[rule 78](../../rules/78-a-generated-video-is-a-checked-storyboard.md). Prices and margin: [`docs/business/`](../business/README.md).
Every number below is an admin setting, listed with its default in [media-tools-settings](../06-data/media-tools-settings.md).

---

## What the user gets

| What                            | How it works for the user                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One short video clip            | Asked for in chat. One clip, made by a video model. This path already existed; it now also knows the picture height.                                          |
| A longer, multi-scene video     | Asked for in chat. A written storyboard becomes several scenes, a voice, music, captions and one finished file. Off at first; on since its live tests passed. |
| Voice (read aloud, speech)      | Several voices are tried in order; the first that works answers. The answer names which one spoke.                                                            |
| Music                           | One song from a music model, with a second model as backup.                                                                                                   |
| Reading speech (audio to text)  | Uploaded audio or video is turned into text by a chain of providers; word times are kept for Highlights.                                                      |
| Pictures                        | Same as before, plus an admin switch that can turn pictures off (see "Recheck").                                                                              |
| Vendor web search and code runs | A chat model's own vendor can search the web or run code during an answer. Metered, never inside deep research.                                               |

---

## The owner's binding answers

These were given before the build and are kept here as the source for what the code must do.

1. **Filmed video is the first choice.** At normal quality Grok films first and Google is the fallback; for best quality Google films first and Grok is the fallback. In the code the order is fixed (a constant), not an admin list.
2. **Drawn video is second.** A "drawn" scene is built from pictures and text by our own renderer. It is used when the user asks for it, for the Free plan, and as the fallback when a filmed scene cannot be made.
3. **Length.** 60 seconds is the seed maximum and an admin can raise it. 15 seconds is the seed default.
4. **Plans.** Video is on every paid plan, paid from credit. Free gets one 15-second drawn video per month.
5. **Margin.** 20% on top of the vendor cost for filmed video, music and pictures. None on chat tokens, voice, reading speech or vendor tool calls.
6. **Voice.** The best vendor is on top, Google is only a fallback, there are several fallbacks, and an admin can reorder them. There is no dependence on a direct ElevenLabs account; ElevenLabs voices come through OpenRouter.
7. **Real people.** Allowed, relying on the vendors' own filters. Hard refusals stay: minors, and sexual content about real people.
8. **Price shown before start.** The user sees the price. Above a set amount the user must confirm with Start. The platform pays for one repeat of a bad scene. The ClawAI end card is added on the Free plan only.
9. **Vendor search and code tools.** ON and metered. Never inside deep research.
10. **Pages and words.** The marketing page, the plans page, billing text and the docs must mention these features. OpenRouter `:batch` models are hidden from the model picker but may be used as background tools. Variable-price routers are estimated. Everything tunable is an admin setting.

---

## The switch chain (all off at first)

A video project only runs when the first two are on, and a drawn video also needs the third. The first two are seeded off and switched on in production; the third is seeded on. The page constant is true since 2026-12-24.

| Switch                               | Where                  | Seed default                  | Effect when off                                                                                                     |
| ------------------------------------ | ---------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `media.video.projectsEnabled`        | image-service settings | off                           | New videos, starts and retries refused (`VIDEO_PROJECTS_OFF`); made videos stay readable; chat makes one clip       |
| `file.compose.enabled`               | file-service settings  | off                           | creating a project is refused as `NOT_AVAILABLE`; no scene is composed                                              |
| `media.video.motionEnabled`          | image-service settings | **on** (seeded on 2026-12-24) | drawn video (and the Free plan video) is refused when turned off; useless while the two switches above are off      |
| `VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED` | frontend constant      | true (false until 2026-12-24) | `/features/video-in-chat` answers 404, not in sitemap or footer; plan lines and the video FAQ question draw nothing |

Other media switches (`media.enabled`, `media.image.enabled`, `media.speech.enabled`, `media.music.enabled`) and the vendor tool
switches (`chat.vendorToolsEnabled` and friends) default on. Plain voice, music, reading speech and vendor tools are therefore
live as soon as the code ships; the video project path needed its switches, which are now on in production.

---

## Multi-scene video (live since 2026-12-24)

Steps, in order: storyboard, scenes, voice, music, assemble, check, deliver.

1. Chat's routing turn marks the message as a video request and carries the wishes (seconds, shape, height, style, look, voice, music) in the `message.routed` event. There is no new event and no `make_video` tool.
2. Chat asks image-service for the limits, has the storyboard written by the chat model picked for the thread (from the first message on), else the one that answered last, else by the admin-chosen planner models (the storyboard writer lives in chat-service, `video-director`), and creates the project. Before any price or vendor call the storyboard text is screened for sexual content with minors or about real people; a blocked story is refused and an unreachable screen refuses too (fails closed). If projects are off or image-service cannot be reached, chat uses the single-clip path.
3. The user sees a card in the chat that shows the price and a Start button. The card polls the project about every 3 seconds, at most 600 times.
4. On Start, a worker runs the steps one scene at a time. Each scene is its own job in file-service (`compose`). A filmed scene walks a vendor ladder (Grok 1.5 Lite then Omni 1.2 for normal quality; Omni 1.2 then Grok 1.5 for best). The quote is the price of the first rung; a later rung is used only if it costs no more than the quote for that shot, otherwise the scene is drawn. The ladder is a code constant, not an admin list.
5. A bad scene is remade by the platform up to `media.video.remakesPerShot` times, at the platform's cost. A failed join is tried again from the stored scenes, with no new vendor call, up to `media.video.assembleAttempts`,
   before anything is refunded.
6. The user can stop (finished scenes stay paid), retry the project or a scene, and get captions. A retry reuses the kept clips, pictures, voice and music without charging again; what a refunded project had paid for itself is not reused. When `media.check.enabled` (off) is on, a first-try clip is sent back to the judge for one yes-or-no check on one frame; a judge that cannot answer lets the clip through unchecked.

How money works today (this is the code, and it differs from the ADR wording):

- **Nothing is charged at Start.** Each paid step places its own hold on the credit wallet when it begins and settles or releases it when it ends. The price shown is a quote from auth-service.
- A hold that is never settled is released by the credit sweeper after 15 minutes. A settle that arrives after the sweep is booked in `credit_late_settles`.
- Filmed video, music and pictures carry the 20% margin, added in auth-service only. The stored vendor cost is unchanged; the margin and charged amount sit in two extra columns.
- When we fail to give a file, the tokens come back (`job-refund`, reason NO_FILE).

Free plan: `media.video.freePerMonth` (1), `freeMaxSeconds` (15), `freeMaxCostCents` (15), drawn only, with the ClawAI end card.

**Pictures of a drawn video** (built 2026-12-24, not yet run against a vendor): plain text scenes get one generated picture each, at most `media.video.maxPicturesPerVideo` (4). The model is fixed to Grok Imagine because it has a price per picture. Each picture is in the price shown before Start, passes the content gate, and is held and paid on its own. A picture that is refused, fails, or now costs more than the accepted price is left out: the scene is drawn without it and nothing is charged. A Stop after the vendor already made a picture still charges it. No pictures: the Free monthly video, an account that cannot buy credit, pictures switched off, or the filmed fallback scenes.

A voice-over longer than the picture is left out and not charged. When our fault leaves no video, the paid clips, pictures, voice and music are refunded.

The voice and music steps ran in the live tests; the judge step has not run. The voice and music come from the audio module's own path, so each is its own hold, and captions are built from the voice's timing. The quality check is off by default (`media.check.enabled`). The storyboard is written by the chat model that answered the thread last; when there is none (a first message) or it gives nothing usable, the admin planner models write it. The price of a voice, music or first-choice clip is not checked again between the quote and the hold: an admin price change inside `quoteValidMinutes` is charged at the new price.

---

## Voice, music, reading speech

- **Voice.** `AUDIO_AUTO` walks four admin slots (`media.speech.voice1Model` to `voice4Model`). Defaults, in order: Grok TTS, ElevenLabs v4 Turbo (through OpenRouter), Gemini 3.8 Flash TTS, Gemini 3.8 Flash-Lite TTS. Each try holds its own money; a try is skipped when no connector or no price row exists; the walk stops on cancel, a different payment error, a content refusal, a storage failure or a file that is too large. The Read aloud button uses this chain: a routing migration (`20261224180000_tts_voice_default_to_speech_chain`) empties the `TTS_VOICE` role when it still holds exactly the two rows the old seed wrote (Gemini first, OpenAI `tts-1` second); an empty role means "use the speech list", and an order an admin edited is left alone. OpenAI speech closes on 2027-01-06. An admin list saved in the `TTS_VOICE` role still wins over it.
- **Music.** First model Lyria 4, backup Lyria 3.5 (used when the first is unavailable, over quota, timed out or unpriced). Music is metered in image units.
- **Reading speech.** `file.stt.providerOrder` default Gemini, then Groq, then OpenAI. Only providers with a connector and a price are used. Word times from Gemini and Groq are kept for Highlights.

## Vendor web search and code tools

- Decided in one place (`decideVendorTool`) for CHAT and COMPARE only. Denied in privacy modes, in the coding agent, when other tools are offered, when our own search already ran (web search), when the user switched research off or a connected app is on the turn (web search), and when the model has no price row. Paid plans only by the accepted option.
- Limits per answer: 3 searches and 2 code runs by default; a hold is the maximum uses times the rate.
- The Free plan does not get them (`chat.vendorToolsFreePlanEnabled` is off; the owner accepted "paid plans only" over the extra-payment option).
- Seeded rates are in the routing seed (version 22); a missing rate means the tool is not offered, never free.

## Prices, margin, no price row

A model outside every price family, or with no price row at all, is refused, never free; a known family with a missing size bills at that family's dearest size. Video prices are per second and per height (`<model>@<height>p`). The bare row of Omni 1.2 is its dearest size; the bare rows of the Grok models are their 720p price, the size the adapter sends. Seed values and a worked price table are in [media-pricing](../business/media-pricing.md). Margin is 20% (`auth.mediaMarginBps` 2000, added in auth-service only, none on voice).

---

## Known gaps and what to read

- Only the parts named in the status line above were tried live. Real render time and peak memory of the compose engine are not measured.
- The settle retry queue is now kept in each service's own database (`payg_pending_finalizes` in chat, file and image), so a restart no longer loses a waiting settle. Not yet run against a real restart.
- `media.marginPercent` and the nine `media.vendorTools.*` switches were read by nothing and were removed on 2026-12-24. The real ones are `auth.mediaMarginBps` and `chat.vendor*`.
- Job ids of the Omni vendor live only in memory; after a restart that scene is treated as "state unknown" and remade once by the platform.

Related: [video flow](../03-architecture/end-to-end-data-flow.md), [runbook](../11-runbooks/runbook-media-job-stuck-or-vendor-down.md),
[settings table](../06-data/media-tools-settings.md), [image generation spec](image-generation-spec.md), [PAYG credit spec](payg-credit-spec.md).

---

## Recheck

- Each paid step holds its own money and nothing is charged at Start (now also written in ADR-329 and rule 78; recheck the ADR text if the money agent changes the design).
- Voice, music, captions and the judge in a project were wired during this work; recheck them, and the pictures step (built, not run live), the quality check still off and which model wrote the storyboard (the thread's last answering model, else the planner models).
- The screen of the storyboard text before pricing (the gate for pictures, voice, music and single clips is not in this document because it was still being built).
- That `media.video.motionEnabled` is seeded on and the other two switches are seeded off (on in production).
- The Free plan rule (plan slug `free`, drawn only) and the lack of a plan check inside image-service.
- The filmed vendor order and the fallback to drawn.
- Code-run charging rates and the hold size of vendor tools.
- The picture on/off switch (`media.enabled`, `media.image.enabled`, error `PICTURES_DISABLED`).

## Owner decisions, 2026-12-24 evening

- Videos of several scenes are switched on for everyone only after a live test passes on QA accounts, for at most $3. A failed test means they stay off.
- One video may cost the user up to $8 (`media.video.maxCostCents` 800, was 600), so 60 seconds in the best quality fits. Above $1 the user sees the price and presses Start.
- First test: a drawn video passed (15 s, voice and music, 68 s to make); a filmed one was refused for its price lookup, so the switch is off.
- Later the same day: both live tests passed and videos of several scenes went on for users (ADR-329, "Live status").
