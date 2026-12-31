# 78 - A generated video is a checked storyboard

**Status:** STRICT, product and money (owner decision, 2026-12-24) · **Owner:** image-service, file-service, convert-worker ·
**Extends:** [rules/37](37-payg-credit-integrity.md), [rules/73](73-every-byte-a-user-hands-us-is-scanned-before-use.md),
[rules/76](76-business-and-operational-numbers-are-registry-settings.md) ·
**ADR:** [ADR-329](../docs/13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md)

**Built status, stated plainly.** This rule is the standing form of ADR-329. The storyboard schemas, the worker engines, file-service
compose, the video project tables and runner, the storyboard writer and the per-step money are **built and switched off**
(`media.video.projectsEnabled` and `file.compose.enabled` seeded off; the public page answers 404). Nothing has been run end to end or
tried with a real vendor yet. The chat tool that starts a video is `generate_video`; there is no `make_video` tool and no
`VIDEO_STUDIO` charge. Where an item below is not yet behaviour it says so.

## Purpose

A video costs real money in many steps, runs on a small shared worker, and starts from words a stranger can influence. A model
that writes free text into a renderer, a hold that expires mid-film, or a step bought twice each lose money or run attacker input.

## Applies to

Every code path that makes a video from more than one step: the storyboard, the filmed shots, the drawn scenes, the join, the
quote and the charge, and every screen or tool that starts one.

## Mandatory rules

1. **The storyboard is data, never code.** It is a zod-checked form (`motionSpecSchema`, `assembleSpecSchema`) with fixed lists
   (scene kinds, movements, styles, shapes, sizes, frame rates) and hard limits on scenes, letters, pictures and seconds. No
   model output is run, evaluated or put into a command, a path, a link or a filter string. Words reach ffmpeg through files.
2. **Check before money.** The storyboard is validated, repaired at most once, and priced before any vendor call. A storyboard that
   cannot be made valid is refused with a fixed sentence; it is never cut quietly to fit. What the user asked (length, shape,
   size, scene count) is never silently reduced: a change is shown on the card.
3. **One project, one payer, per-step money.** Every generated video is a video project. Start charges nothing: each paid step (shot,
   voice, song, picture) holds its own money when it begins and settles or releases it when it ends; no hold is open across steps and
   each step must fit inside one hold. The quote is the highest the video can cost and is shown before Start; above
   `media.video.confirmAboveCents` the user must press Start. Free is paid by the platform inside its own cap and never touches the
   wallet. Metering off means filming is refused, not given away.
4. **A step is bought once.** Each paid step (voice sentence, picture, shot, song) is stored when done, keyed so a restart or a second Start
   does not buy it again. A repeated bad shot is paid by the platform (booked, inside its daily cap); the user never pays more than the
   quoted number.
5. **A price has a size and a source.** `videoPriceKey(model, height)` gives `model@720p`. A size with no row, or an id of a known
   family with no row of its own, bills at that family's dearest size; only a model outside every family is refused. Never free, never
   guessed low. Money is integer micro-dollars. The user sees one number: what leaves their credit, never a vendor price or the margin.
6. **Filmed first, drawn second.** "Make a video about X" films; drawing is on request, for Free, and when filming fails or credit runs
   out, and the user is told when a shot became a drawn scene. The fallback vendors are a fixed ladder in code
   (`FILM_LADDER_NORMAL`, `FILM_LADDER_BEST`); changing it is a code change with a price row for every size. A model an admin
   chooses (voice slots, music, picture) is picked from the shared picker, never typed (rule 71).
7. **One render at a time, one scene per worker job.** Only file-service calls convert-worker. A whole film never sits in the
   worker's `/tmp`; frames are never written to disk. A waiting user conversion goes before the next scene. A new size or length
   limit is measured in the production container first; peak over 1.5 GB or output over 50 MB stops the slice.
8. **Every byte is scanned** before it is stored, parsed or shown: vendor clips (known https hosts, size and time limits, no private
   address unless the download host is the admin's own configured base host of that vendor, Veo only today), drawn output and joined output. A new entry is listed in `tools/__tests__/upload-entry-points-scanned.test.mjs` and
   `context/upload-entry-points.md` (rule 73).
9. **Every number is a setting** (rule 76): scenes, letters, pictures, frame rate, render timeout, longest video, price ceiling, margin,
   daily caps. Worker limits are `convert.*` settings sent with the job, not repeated in another group.
10. **Honest output.** The card and file say it was made by AI and state the real source size; vendor marks (SynthID, C2PA) are kept;
    sexual content with minors and sexual content of real people are refused before any credit hold or vendor call, on every picture,
    video, voice and music path, by one shared gate: `apps/claw-image-service/src/modules/content-safety` (`ContentSafetyService`, port
    `CONTENT_SAFETY_PORT`, judge `GeminiContentJudgeAdapter` over `modules/media-judge`), called from `ImageGenerationService`,
    `VideoGenerationService`, `AudioGenerationService` (a new request and a retry), and `VideoProjectCreateService` when a project is created. The judge reads any language (no English word list); a verdict is cached; a silent
    judge refuses a video, a voice or a song (503, no charge) and lets a picture continue on the vendor filters with a warning and a metric. The check has
    no off switch, by decision of 2026-12-24: a switch someone forgets on is a legal risk, and a silent judge is already handled.
    Admins tune its model, waits, cut-off and cache size; none of these can disable it. Chat "Read aloud" is outside this gate: it only
    speaks a reply that is already on the user's screen, so a check would add delay and protect nobody (lead's default, 2026-12-24).
11. **Tested through the real entrance:** a huge storyboard, hostile text inside a scene, another user's file id, a second Start,
    Stop during a settle, a vendor that returns the wrong length or HTML, right-to-left and CJK text. Never log a prompt, key or provider body.

## Prohibited

- Running, evaluating or templating anything a model wrote into ffmpeg, a shell, a browser or a script.
- Adding a free-text field to the storyboard form where a fixed list will do.
- A hold kept open across the steps of one video.
- A vendor call for a model or size with no price row.
- Silently cutting a video the user asked for.
- A tuning number as a constant or env variable.

## Related

[skills/add-a-motion-scene-or-style.md](../skills/add-a-motion-scene-or-style.md) ·
[skills/add-a-media-generation-provider.md](../skills/add-a-media-generation-provider.md) ·
[skills/verify-video-generation-live.md](../skills/verify-video-generation-live.md)

## Enforcement

- Mechanism: `apps/claw-chat-service/src/modules/video-director/__tests__/director-parse.spec.ts` - a storyboard is parsed and checked.
- Mechanism: `apps/claw-chat-service/src/modules/video-director/__tests__/director-motion.spec.ts` - the director's motion scenes.
