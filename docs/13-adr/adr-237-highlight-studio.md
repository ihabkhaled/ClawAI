# ADR-237: Highlight Studio turns a long recorded video into clips, on live-service, fail closed

- Status: Accepted (2026-11-30). Built and tested on fakes and real tools in the dev container; **not live**. The
  policy is seeded with `featureEnabled: false`. The open items below block switching it on.
- Owner request: a long video in, short clips out, each with a recommended title, description and one comma-separated
  tags string in the user's language, always downloadable; optional upload to the user's own YouTube channel, never for
  a YouTube-link source.

## Decision

1. **Where it lives.** `claw-live-service/src/modules/highlights/`, tables `highlight_*` in `claw_live`, routes
   `/api/v1/highlights/**`. The same image runs as `live-service` (`LIVE_ROLE=api`) and as a limited
   `highlight-worker` container, so ffmpeg never starves live captions. The worker holds neither `JWT_SECRET` nor
   `ENCRYPTION_KEY`. Sub-modules talk through `contracts/` and ports; `highlights/shared/` holds what several use.
2. **Engine.** A Postgres job engine with leases and a fencing generation; RabbitMQ carries events only. Stages register
   themselves and run in phases. A closed gate (switch off, kill switch, unreadable policy) holds jobs, it does not fail
   them.
3. **Understanding and choosing.** Local detectors read every frame and the whole audio track; a platform vision chain
   views one frame a second; code shortlists candidates; the user's 3 to 5 picked models judge them blind; the first
   pick writes the clip text. A pick qualifies with 90% of its own batches or all but one of them; at least two picks
   must qualify.
4. **Money.** Two surfaces. `HIGHLIGHT_STUDIO` is a fixed price from the versioned policy (source minutes and
   renditions); `HIGHLIGHT_MODELS` bills the user's picks per token through chat-service. Every priced call reserves
   against the job's approved maximum first (a database row, recovered after a crash); a cost nobody disclosed counts at
   its reserved maximum, and the estimate prices the same call plan. Neither surface is on the free allowance.
5. **Charged for what was analyzed (owner, 2026-11-30).** The whole price of a 10-minute block is held; only the viewed
   share is settled, rounded down. Under 80% of a block's sheets viewed, the block is not charged and is retried.
6. **Plan limits (owner, 2026-11-30).** All plans, Free with a small limit. The monthly limit does not count a job that
   failed because of our error: only clearly user-caused failure codes count a failed job, and unknown counts as ours.
   Finished, cancelled and deleted jobs count, and a deleted failed job stays excluded (its tombstone keeps the code).
   The daily limit counts everything, which bounds abuse.
7. **Publishing.** Optional, off until an admin configures a Google OAuth app. Never a YouTube-link source. Three
   declarations without defaults and a rights attestation. `videos.insert` has no idempotency key, so an unknown outcome
   is never retried on its own. **Automatic uploads are always private** (owner, 2026-11-30), only for clips that passed
   every check (frame check `PASS`, clean cut, no safety or context flag), at most 5 per job, best rank first. A manual
   upload keeps the user's choice.
8. **Gate.** `HIGHLIGHTS_USE` plus the policy: switch off or kill switch refuses new work; a user's own reads,
   downloads and deletes always work; a disabled plan refuses create only.

## Alternatives rejected

- A new service: another database, queue and deploy unit for work that reuses Live's source, speech and billing code.
- One flat price for everything: cannot cover arbitrary user-picked models.
- Charging a whole analysis block whatever was viewed: the user would pay for parts nobody looked at.
- Counting every failed job against the month: a Free user whose only job failed by our fault would have none left.
- Classifying failures the other way (count unless clearly ours): a new or misread code would silently cost the user.
- Letting automatic uploads use the job's visibility: AI-written titles would go public before anyone looked.

## Consequences

- A single host: clips and work files are on a shared local volume.
- A failure that is really the user's but not in the list does not count. The daily limit is the bound.
- A crash after a block was charged and before its unit was saved: the retry views it again and charges nothing more,
  even if it then views less.
- Not built: smart reframing, re-render and trim, caption settings, word timing, a probe daily cap, download resume,
  Google's 30-day refresh rule for stored video ids, automatic refunds (v1 is an admin credit).
- **Open before enabling:** the media worker runs untrusted decoders and still holds the inter-service token, which can
  read decrypted provider keys and call billing routes (platform model calls must leave the worker, or it needs a narrow
  token); no network boundary or egress limit around the worker; real-video, real-model, real-Google and browser runs.
- Reversal: `featureEnabled: false` or the kill switch. The schema is additive.
