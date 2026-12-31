# Skill — Verify video generation live

**Use when**: you changed video generation (image-service `video-generation`, the chat `VIDEO_*` providers, the video bubble) and must prove it on the running stack. Video costs real money per clip.

**Governing**: [ADR-137](../docs/13-adr/adr-137-video-generation.md) · [ADR-329](../docs/13-adr/adr-329-a-video-is-a-storyboard-small-paid-steps-and-one-local-render.md) and [rule 78](../rules/78-a-generated-video-is-a-checked-storyboard.md) (video projects; built and switched off, section 5) · [rules/37](../rules/37-payg-credit-integrity.md) item 17 (video finalizes on measured `videoSeconds`, never zero tokens) · mechanics in [verify-a-batch-live.md](verify-a-batch-live.md) · failure triage in [runbook-video-generation-failure.md](../docs/11-runbooks/runbook-video-generation-failure.md)

---

## 1. Make the stack run your code

1. Pull `main` in `D:\Freelance\Claw`. Dev containers compile the MAIN checkout's `src`, so a worktree edit never deploys.
2. `./scripts/claw.sh service:rebuild` each of: image, file, auth, routing, chat. Rebuild, not reload or restart: shared packages and Prisma are baked into the image.
3. nginx: **restart** `claw-nginx` (a reload serves the stale bind-mounted config; see [runbook-nginx-stale-config.md](../docs/11-runbooks/runbook-nginx-stale-config.md)). `/api/v1/videos` must be proxied.
4. Do not edit service `src` during the run: a dev nodemon restart mid-job times the job out (holds are released).

## 2. Cost: shortest clip, 720p

| Model (price row used)                                      | Vendor price per 4 s clip | Charged with the 20% media margin |
| ----------------------------------------------------------- | ------------------------- | --------------------------------- |
| Gemini Omni 1.1 Flash (flat row, 100,000 per s)             | $0.400                    | $0.480                            |
| Gemini Omni 1.2 Flash `@720p` (69,504 per s)                | $0.278                    | $0.334                            |
| Grok Imagine Video (bare row = 720p, 70,000 per s)          | $0.280                    | $0.336                            |
| Grok Imagine Video 1.5 (bare row = 720p, 140,000 per s)     | $0.560                    | $0.672                            |
| Grok Imagine Video 1.5 Lite (bare row = 720p, 30,000 per s) | $0.120                    | $0.144                            |

Formula: price = seconds x per-second micro-USD of the seeded row (routing seed v22, `model-cost-seed-media.constants.ts` and the
v22 corrections there) / 1,000,000; charged = price x 1.2 (`auth.mediaMarginBps` 2,000), rounded up to a micro-dollar. The Grok bare
rows were corrected in v22 from the 480p price (50,000 and 80,000) to the 720p price, the size the adapter sends. Both are vendor
list prices read on 2026-12-24 and **not verified against a bill**: compare the settled amount with the vendor's own bill on the first
clip before trusting this table.

Run **one 4 s clip per model first**. Only when each completes, run more (retry, cancel, AUTO detection, second user).

## 3. Prove it

- Admin is **unmetered** (`held=0`), so it proves generation, not billing. For metering use a real PAYG user with credit: expect a hold of `videoSeconds` x rate, then a finalize on measured seconds, ledger surface "Video".
- Browser: pick the model, send a short prompt, watch progress, `<video>` plays, download works. Screenshot per breakpoint.
- API: `GET /api/v1/videos/:id` until `COMPLETED`; then the row:

```bash
docker exec claw-pg-images psql -U claw -d claw_images -c \
  "select id, model, status, error_code, started_at, updated_at from video_generations order by created_at desc limit 5"
```

- Cancel: `POST /videos/:id/cancel` mid-job, hold released. Retry: `POST /videos/:id/retry` on a `FAILED`/`TIMED_OUT` row.

## 3b. Image-to-video

Upload a small PNG (`POST /files/upload`, JSON with base64 `content`), then send a chat message
with `fileIds: [id]` and a motion prompt, pinned to a video model (`routingMode MANUAL_MODEL`)
or in AUTO with "animate this image". Expect the row's `sourceFileId` to equal the upload,
status `COMPLETED`, and a different mp4 hash per source image. A GIF, a PDF or an oversized
image must fail with `VIDEO_SOURCE_IMAGE_INVALID` before any hold. One clip per image, 4 s, by hand
(no script for this is kept in the repository).

## 4. What a failure looks like

- **xAI 403** = account out of credits, not a bad key. Top up before blaming the connector.
- **Veo** wants `durationSeconds` as a **number**; a string is rejected 400.
- OpenAI Sora is shut down (2026-09-24): do not test or add it.
- Job `TIMED_OUT` after a restart mid-run: expected, see section 1.4.
- Provider text never reaches the user (fixed sentences); the real body is in `docker logs claw-image-service`.

## 5. Video projects (built, switched off)

The project path is built but off. Do this section only after an admin turns on, in this order, `file.compose.enabled`, `media.video.projectsEnabled` and (for drawn video) `media.video.motionEnabled` on a test stack (ADR-329, rule 78); until then use sections 1 to 4. Nothing here has been run yet.

- **Cheapest proof first.** One drawn video of 15 s (no vendor film; the render is free, so only voice at the first slot, at most 225 characters x 15 micro-USD = about $0.003, and music $0.12 with the margin if asked) from a Pro user, then one filmed 5 s clip on the cheapest model, then one mixed video. A failure is written down and nothing is spent on the steps that depend on it; the other cases still run, and all bugs are fixed together ([rules/48](../rules/48-lint-and-test-only-what-changed.md#parallel-test-rounds)).
- **Money.** Expect one quote (the highest the video can cost), nothing charged at Start, and then one hold and one settle per paid step in `weighted_usage_records` (request id `video-shot:<shot id>:<rung>:<remakes>`), no open hold after the end, and the user's total never above the quote. Above `media.video.confirmAboveCents` the card waits for Start; at or below it the project starts alone. A second Start for the same project does nothing. Stop mid-job: finished steps stay charged, the rest is released. A job with no file refunds through `job-refund` (reason NO_FILE).
- **Fallback.** Force the first vendor to fail (an unpriced test size or a made-up vendor answer, not production abuse); the shot moves to the next vendor of the ladder only if that vendor costs no more than the quote, otherwise it is drawn, and the card must say so.
- **Render.** Watch peak memory of the convert-worker container during the join (under 1.5 GB including `/tmp`) and that a file conversion started meanwhile waits for one scene at most. Output over 50 MB is refused.
- **Right-to-left.** One drawn video in Arabic: text joined, right to left, captions in step with the voice.
- **Free.** A Free user gets one 15 s drawn video a month, an end card, no wallet movement, and a second one in the same month is refused with a fixed sentence.
- **Every byte scanned.** The stored vendor clip, the drawn output and the joined output each have a scan record.
- Never run the live proof against production abuse paths or pentest cases (feedback: no pentest on production); hostile storyboards are tested with made-up data in CI.
