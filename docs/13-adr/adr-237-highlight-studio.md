# ADR-237: Highlight Studio turns a long recorded video into clips, on live-service, fail closed

- Status: Accepted (2026-11-30). Built and tested on fakes and real tools in the dev container, then with real jobs on the
  local stack (2026-11-30); **not live**. The policy is seeded with `featureEnabled: false`. The open items below block switching it on.
- Owner request: a long video in, short clips out, each with a recommended title, description and one comma-separated
  tags string in the user's language, always downloadable; optional upload to the user's own YouTube channel, never for
  a YouTube-link source.

> **Amended 2026-12-04 by [ADR-270](adr-270-highlight-retry-style-request-visibility-and-kept-upload.md):** point 7,
> "automatic uploads are always private", no longer holds: they use the visibility the user chose (default private).

> **Amended 2026-12-01 by [ADR-249](adr-249-highlight-results-last-two-hours.md):** results are no longer kept for
> 7 days. They can be downloaded for 2 hours after the job finishes, then they are wiped.

## Decision

1. **Where it lives.** `claw-live-service/src/modules/highlights/`, tables `highlight_*` in `claw_live`, routes
   `/api/v1/highlights/**`. The same image runs as `live-service` (`LIVE_ROLE=api`) and as a limited
   `highlight-worker` container, so ffmpeg never starves live captions. The worker holds no platform secret (see
   "Worker isolation"). Sub-modules talk through `contracts/` and ports; `highlights/shared/` holds what several use.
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
9. **Cuts between sentences (2026-11-30).** Speech-to-text gives no word or sentence times, so TRANSCRIBE measures
   the pauses in the chunk audio it already holds, and a sentence boundary counts only where the transcript's
   punctuation and a measured pause agree. The cutter picks start and end together from places outside speech, inside
   the user's length; a cut that falls in speech gives way to any clean one. Outro, advert and call-to-action
   sentences are never in a clip. No new model call, no file-service change.

10. **Free: ClawAI pays the picks (owner, 2026-11-30).** A Free job's judge and copy calls are platform-paid inside
    live-service with the platform's key, bounded by the platform daily budget and the Free limits. chat checks and
    counts the daily token quota inside its generate route, so sending them through chat could not exempt them without
    a chat change. Cost: Free may pick only providers a policy chain names, and Live now speaks to those providers for
    user picks too. The better long-term shape is a platform-paid mode on chat's internal generate (no quota, no hold),
    which would lift the provider limit.
11. **Users see the real wallet charge (owner, 2026-11-30).** The job total of the user's own ledger debits, read
    through a new auth route. This shows a job total to subscribers too; rule 37 item 23 withholds per-call cost from
    them, and their credit history already lists each of these debits (ADR-078 addendum, "residual").
12. **Launch label (owner, 2026-11-30).** The new-job screen and the price card say clips work best on narrated video;
    unscripted talk can cut mid-sentence.

## Worker isolation (2026-11-30)

The worker runs untrusted decoders and yt-dlp. Before this decision it held the whole shared `.env`: the inter-service
token (which opens connector-service's decrypted provider keys and auth's billing routes), the shared TLS private key,
and the `claw` database URL, and `claw` is a **Postgres superuser** on pg-live.

1. **Its own root module and environment.** `app/highlight-worker.module.ts` has no HTTP server, no RabbitMQ, no Redis,
   no entitlements and no class that holds a key. Compose gives it an explicit variable list and no `env_file`; the only
   secret is `HIGHLIGHT_WORKER_TOKEN`. The config refuses to boot with any shared secret set, or with a database URL
   that names another role or carries a password. Only `rootCA.pem` is mounted.
2. **A narrow gateway in the API role** (`/api/v1/internal/highlight-worker/`, `HighlightWorker <token>`, constant-time
   compare, refused when the token is unset or equals the inter-service token, token checked before any body is read,
   per-route body ceilings, strict schemas, never routed by nginx). It does: fixed charges (open, commit, abort), platform
   model calls, picked calls, search, speech-to-text and job stream frames. Notifications and finished events were
   already published by the API role; the worker publishes none.
3. **Bound to the job.** A paid call needs the job, read by the API, to be `RUNNING` under exactly the named lease, not
   stopping, not tombstoned, with the feature on and no kill switch. The worker names no user, surface, amount, model,
   system prompt, URL or policy: the API takes them from the job row, the pinned policy and its own code. An analysis key
   must be one of the source's planned blocks, a render key a rendition of the job and no more renditions than asked
   for, a request id a real unit of the job. All spend checks and money rows stay in the API.
4. **Idempotent across the hop.** Open, commit and abort can be repeated: a repeated open reuses the reservation and
   auth's open hold, a repeated commit answers from the ledger, an abort touches only an uncharged open reservation of
   its generation, and an unanswered commit is never aborted. A picked call already in flight is joined, an answered one
   replayed from `highlight_model_calls`; the worker hanging up does not abort it unless the job is stopping.
5. **A restricted database role** `claw_highlight_worker`, written by the API at boot with a password derived from the
   worker token. Without it, point 3 would protect nothing: a taken-over worker could rewrite a job's owner or cap.
   Column grants and three triggers keep ownership, picks, price, cap and policy out of reach and forbid restarting an
   ended or paused job. Money tables, other Live tables, rights and YouTube tables are not readable.

`LIVE_ROLE=all` (development) keeps calling directly. The gateway path is proven by tests that run the API-side modules
and the worker-side adapters against each other, by `highlight-worker-db-role.pg.spec.ts` on a real Postgres, and by a
two-container run of the built image (see the QA record of 2026-11-30).

## Worker network boundary (2026-11-30)

A compromised decoder or yt-dlp opens its own sockets, so the in-process egress guard cannot be the boundary.
Production:

1. The worker is on two **internal** networks only: `claw-highlight-link` (live-service and the database relay)
   and `claw-highlight-egress` (the egress proxy). Both set `gateway_mode_ipv4: isolated` and
   `inhibit_ipv4: 'true'` so the Docker host holds no address on them. Measured on engine 29.7.2: `internal: true`
   alone still reached host services through the bridge gateway.
2. **`highlight-egress`** runs the existing guard class as its own container, the only member of an ordinary
   bridge. The worker's per-run loopback proxy chains to it (`HIGHLIGHT_EGRESS_URL`, required) and keeps the
   byte cap; names are resolved and judged by the proxy. The share-link redirect request goes through it too.
3. **`highlight-db-relay`** copies bytes to the constant `pg-live:5432`, so pg-live is not attached to a new
   network and **no database container is recreated** on the first deploy.
4. Both sidecars hold no secret, variable, volume or published port.

No host firewall rule is required. Proof: `tools/__tests__/highlight-worker-network.test.mjs` (every compose
file) and `scripts/qa/highlight-worker-network-proof.mjs` (real containers in a throwaway project: the real API
and worker healthy on these networks; datastores, services, the host, metadata and the direct internet blocked).

**Still open.** A taken-over worker can call any live-service route (without nginx's limits; each still asks for
its credential), speak to pg-live through the relay (its restricted role, and password guesses against the
others), and send data to any public address on ports 80 and 443. It reads every highlight job's rows and both
highlight volumes, can corrupt or fail jobs, and can spend a queued or running job's approved maximum (and
bounded platform calls) for work not done. A container escape is not covered. live-service itself still runs
yt-dlp beside all its secrets on the shared network. Development runs one process and is not isolated. A
takeover of a sidecar would reach what any container can (an optional host rule is in the
[runbook](../11-runbooks/runbook-highlight-worker.md)). If live-service restarts while a picked call is in
flight and the worker keeps its lease, that request id's reservation stays open for the claim: the unit's
retries fail (money stays bounded; a deploy recreates both and releases leases). One live-service replica is
assumed for the in-flight join.

**First real jobs (2026-11-30).** The pipeline completed on real recordings with real models. Captions, judge and copy
speech and the shown "why" were wrong and are fixed. Open before switching on: how a Free account pays its picks
(it cannot finish a job today), and cuts that fall inside sentences. See "First real jobs" in the
[service guide](../04-backend/service-guide-live.md).

## Alternatives rejected

- A new service: another database, queue and deploy unit for work that reuses Live's source, speech and billing code.
- One flat price for everything: cannot cover arbitrary user-picked models.
- Sentence times from the transcription model (Gemini): it has no segment API, and asking it for times in the prompt
  would let a model own a timestamp.
- Word timestamps from the local speech container (whisper): a new file-service contract, minutes of CPU on the
  one production host for every long video, and word starts that run early into the silence before them. Used only as
  an independent check.
- SCAN's `silencedetect`: a fixed level that narration over music never reaches, rounded to whole seconds.
- Charging a whole analysis block whatever was viewed: the user would pay for parts nobody looked at.
- Counting every failed job against the month: a Free user whose only job failed by our fault would have none left.
- Classifying failures the other way (count unless clearly ours): a new or misread code would silently cost the user.
- Letting automatic uploads use the job's visibility: AI-written titles would go public before anyone looked.
- A narrower copy of the inter-service token for the worker: every service accepts that one token on every internal
  route, so narrowing it means changing every service.
- A gateway without a database role: the worker's own database access would let it forge the facts the gateway checks.
- Moving only the key lookup out (returning provider keys to the worker per call): a taken-over worker would keep them.
- Proxying the auth, chat and connector calls one for one: the worker would still compute amounts and write the ledger.
- The worker on an ordinary bridge of its own, with `DOCKER-USER` rules for metadata and the host: the main
  protection would depend on hand-made host state that a reboot or a re-created network loses.
- Attaching pg-live to the worker's network: the deployer never recreates a database, so the first deploy would
  need a manual database recreate, and a forgotten one would fail the rollout half-way.
- One sidecar for both the relay and the proxy: the internet-facing proxy would sit on the datastores' network.
- A third-party proxy or `socat` image: a second address rule to keep equal to ours, and a new image to patch.

## Consequences

- A single host: clips and work files are on a shared local volume.
- A failure that is really the user's but not in the list does not count. The daily limit is the bound.
- A crash after a block was charged and before its unit was saved: the retry views it again and charges nothing more,
  even if it then views less.
- Not built: smart reframing, re-render and trim, caption settings, word timing, download resume, automatic refunds
  (v1 is an admin credit). Built 2026-11-30: the probe daily cap, YouTube's 30-day rule for stored video ids, the
  eligible-model picker and the policy editor's bounds.
- Production runs two more small containers of the same image (the relay and the egress proxy). Either one down
  stops Highlight jobs, never Live Intelligence.
- Sentence cuts are reliable on narration and weaker on unscripted talk. Speech-to-text pieces of at most 12 s were
  built on 2026-12-01 ([ADR-247](adr-247-highlight-speech-pieces-and-forced-cuts.md)): about 2.7 times the speech
  calls, about 16% more speech-to-text cost.
- **Open before enabling:** a real-Google run, and a platform budget split so Free jobs cannot use up the platform
  calls of paid jobs. Unscripted talk ships with the label above. A 31:46 job ran on 2026-11-30 (about 5 minutes).
- Reversal: `featureEnabled: false` or the kill switch. The schema is additive.

## Addendum 2026-11-30: feature access, a separate Free cap, Free picks through chat

- New work follows [ADR-242](adr-242-one-feature-access-rule-and-a-monthly-thread-allowance.md); owner reads,
  downloads, deletes, cancels and disconnects carry no permission. `plans[slug].enabled` is retired: it stays in the
  strict schema and can only refuse, so switching a plan off in the plan editor and then publishing the flag true can
  never open anything by itself. This closes "Permission cannot hide the feature".
- **Free picks go through chat with `platformPaid`** (owner 2026-11-30: any provider the Free plan allows), replacing
  the platform's own provider dial and its "only providers a policy chain names" limit. chat keeps no replay for
  these calls, so live's record, its per-request dial cap and its reservation stay the only guards.
- **Two daily platform caps, reserved atomically.** Free jobs have their own (5 USD, admin-editable), so Free use
  never stops a paid job. The reservation is the provider cost row itself, written with the call's maximum under a
  per-bucket advisory lock. Rejected: a separate counter table (a second ledger to reconcile) and a check without a
  reservation (calls in flight passed the cap together). This closes the open point "a platform budget split".
- New policy numbers are optional and written by nothing, because the schema is strict and an older image would refuse
  a version that carries them.
- The YouTube app answers "waiting for keys" until an administrator enters them.

Details: [service-guide-live](../04-backend/service-guide-live.md), "Feature access, per-plan limits and the platform
caps".

## Addendum 2026-12-01: only usable replies are charged, and outages are waited out

[ADR-250](adr-250-unusable-model-replies-are-the-platforms-cost.md) amends point 4 (a pick's unusable reply is the
platform's cost; an unrecorded pick reservation counts 0, not its maximum) and the engine's retries (a dependency
outage gets about 26 minutes).

## Addendum 2026-12-01: no pick has to see images

Production disabled Start with "At least 2 of your models must be able to see images", and the screen did not show
which models could (the owner's report). Two causes: the shared row never drew the Vision badge, and the Ollama sync
guessed vision from the model name, so no Ollama model could see.

- **Decision (owner):** any picks may start. `minVisionModels` may be 0, is 0 by default, and stays editable.
- **Why this is safe:** a judge without images already judged from the speech and the platform vision chain's notes,
  and the frame check already answered `UNAVAILABLE` and kept the candidate. Scoring, quorum and the estimate do not
  depend on it (proved with 0, 1 and 2 seeing judges, including full 11-stage runs).
- **What stays strict:** auto-upload takes only a passed frame check. The screens say so.
- **Existing policy:** a migration publishes a new version with 0 when the active value is 2. Rejected: treating the
  stored number as advisory (the admin field would silently do nothing) and a seeder upgrade keyed on the value 2 (it
  would undo an administrator's later 2 at every start).
- **Vision flag:** [service-guide-connector](../04-backend/service-guide-connector.md), "Ollama vision comes from
  Ollama".

## Addendum 2026-12-02: the YouTube link path is best effort and never goes around the bot check

Production showed YouTube blocking the data-centre address at times (4 bot-checks in 6 hours; link checks answered
`HIGHLIGHT_SOURCE_SERVER_BLOCKED` 4 times and `HIGHLIGHT_SOURCE_TIMEOUT` 5 times in 12 hours, the same video fine hours
earlier).

- **Decision (owner):** no cookies, account, proxy or residential pool, PO-token provider, solving or skipping the check,
  or higher request rate. Sure results come from the user's own file (ADR-254); the link path stays best effort.
  Re-checked 2026-12-13 against Webshare's offer and found NO-GO on cost, policy and our own egress address check:
  [investigation](../research/webshare-proxy-investigation.md).
- **What changed:** the probe asks again at most twice after jittered waits of about 4 s and 12 s (a timeout, or
  YouTube's server block on a YouTube link), inside a 55 s budget and the existing per-user limits; the API role keeps
  facts 10 minutes and a failure 2 minutes in Redis, keyed by the hashed canonical video id; error codes are unchanged;
  logs carry only `ytdlpErrorCategory`. The yt-dlp pin only moves up and only to a release at least two weeks old, so it
  stays 2026.10.26 until 2026-12-07 (then 2026.11.23, hash recorded in the service guide).
- **Rejected:** a retry of the download (the engine already retries transient units), retries in parallel, a longer
  budget than the gateway's read timeout, and a cache of the caller's own refusals (length, capacity).

**Changed 2026-12-13:** after our own attempt is refused, and only when an admin switched it on, the API role asks a paid
fetch service for the length and a download link, and the worker downloads and scans it; cookies, accounts, proxies, IP
pools and PO tokens of our own stay banned. See [ADR-302](adr-302-highlight-paid-fetch-for-refused-youtube-links.md).

Details: [service-guide-live](../04-backend/service-guide-live.md), "YouTube link path".

## Addendum 2026-12-02: the experimental `youtube.download` scope can be requested, and is used for nothing

Google's console and consent screen offer `youtube.download` ("Download your public YouTube videos") for our OAuth client
(the owner confirmed it). It is absent from Google's published API definition (revision 20261201) and no published
method accepts it.

- **Decision (owner):** it may be added to the OAuth request. Nothing may use it: no download path, no call to an
  unpublished Google address with it.
- **What changed:** an optional policy switch `youtubeDownloadScopeEnabled` (absent = off, never seeded or migrated).
  On, the sign-in asks for it as an optional extra; the callback still requires only `youtube.upload` and
  `youtube.readonly`, so a user who unticks it connects. The grant is the already stored `scopes` list (no migration) and
  reaches the owner as `downloadScopeGranted`. One POST to Google's public token check after such a connect confirms the
  token carries it; only a boolean is logged.
- **Cost and risk:** users see one more permission; Google's review may ask why it is requested while nothing uses it;
  saving the switch writes a key an older image refuses (roll the policy back first). Off, the request is unchanged.
- **Rejected:** requesting it always (an unused permission on every consent screen), asking for it in a second consent
  round, and any experiment with a download call.
