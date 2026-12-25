# File conversion worker (`claw-convert-worker`)

Opens users' existing files with real programs (ffmpeg, qpdf, poppler, tesseract, 7-Zip, sharp and others)
and answers with new ones. It is the most exposed code in the stack, so it is the least trusted container: no secret,
no database, no internet, and one caller. The decision is
[ADR-317](../13-adr/adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md).

| Fact       | Value                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Compose    | `convert-worker` (container `claw-convert-worker`), both services files                                 |
| Port       | 4023, plain HTTP, never published, no nginx route                                                       |
| Network    | `claw-convert-link`: internal, no host address, members `convert-worker` and `file-service` only        |
| Caller     | claw-file-service, through `CONVERT_WORKER_URL` (set by compose, never in `.env`)                       |
| Runtime    | Plain Node, no NestJS; one forked process per job                                                       |
| Settings   | `convert.*` and `office-edit.*`, hosted by file-service and sent with each job (rule 76)                |
| Code notes | [`apps/claw-convert-worker/CLAUDE.md`](../../apps/claw-convert-worker/CLAUDE.md)                        |
| Contract   | [`packages/shared-convert`](../../packages/shared-convert/CLAUDE.md): settings, limits, framing, client |

## How a file travels

1. chat-service plans the turn and asks file-service. It never calls the worker.
2. file-service checks the owner, scans every input (ClamAV and the other checks, rule 73), prepares the job from the
   admin settings and sends it.
3. The worker runs one engine in its own process, checks the result and answers with the bytes.
4. file-service scans and verifies every output (`@claw/shared-output-verify`), then stores it with the origin of its
   sources.

## Endpoints

| Route                | What                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/v1/health` | 200 with the engine list, running and waiting jobs                                         |
| `POST /api/v1/jobs`  | One job: a length-prefixed JSON header, then the input bytes; the answer has the same form |

There is no token. The network is the whole access control, which is why nothing else may ever join it.

## Engines

What each engine can make from what is one table in code, `FILE_CAPABILITY_MATRIX` (`packages/shared-types/src/file/matrix`);
chat, file-service and the worker all read it, and `matrix.spec.ts` fails when the worker disagrees. In short:

| Engine        | Makes                                                                                      | Can also                                                                     |
| ------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `pdf`         | PDF, PNG, JPG, TXT                                                                         | merge, split, rotate, reorder and drop pages, passwords, shrink              |
| `image`       | PNG, JPG, WEBP, GIF, ICO, TIFF, BMP, PDF, SVG                                              | resize, crop, compress to a size, animation, QR codes; opens HEIC            |
| `audio`       | MP3, WAV, M4A, OGG, OPUS, FLAC, AAC (read only), and the sound of any video above          | trim, join, speed, volume; converts subtitles                                |
| `video`       | MP4, WEBM, MOV, MKV, GIF, AVI, MPG (MPEG-PS/TS), OGV (read only), still pictures, SRT, VTT | trim, join, resize, crop, mute, speed, frames, subtitles, picture slideshow  |
| `data`        | CSV, TSV, JSON, XLSX, YAML, XML, TOML, SQL, PARQUET, ODS                                   | choose columns and sheets, filter, sort, remove duplicates, merge, split     |
| `office-edit` | DOCX, XLSX, PPTX                                                                           | change words and cells, delete rows and columns, reorder and drop slides     |
| `archive`     | ZIP, 7Z, TAR, TAR.GZ                                                                       | take single files out; opens RAR, never writes it                            |
| `ocr`         | TXT, MD, DOCX, XLSX, CSV, searchable PDF                                                   | read scans and photos                                                        |
| `compare`     | a report as TXT, MD, HTML, DOCX, CSV, JSON or XLSX                                         | two files, text or tables                                                    |
| `mail-merge`  | DOCX, TXT, MD, HTML, ZIP                                                                   | one letter per row of a sheet                                                |
| `motion`      | MP4 (a drawn video from a storyboard, `create` only)                                       | text, lists, charts, shapes, your pictures and clips, captions, voice, music |
| `assemble`    | MP4 (your clips joined, `create` only)                                                     | any sizes and rates, transitions, captions, voice, music                     |

**Deleted rows and columns.** `delete_rows` and `delete_columns` move everything after the gap: cells, formulas on every sheet,
names, merges, rules, links, the filter and chart ranges. A deletion that would leave a formula, chart or merged title without its
cell, or that touches a table, a pivot, comments or an array formula, is refused (`unsupported_structure`) and no file is made.

**Formulas after an edit.** `office-edit` works out the totals an edit changed, so a phone preview shows them and the next
conversion or comparison works. It saves a result only when Excel would certainly give the same. A formula it cannot be sure
of (`NOW`, `MEDIAN`, an array, a table reference, another file) has no result until Excel or LibreOffice opens the file, and
converting that file answers `formula_values`. The work has three admin limits: `office-edit.maxCalculatedFormulas` (50,000; 0
switches it off), `office-edit.maxCalculationMs` (5 seconds) and `office-edit.maxCalculationBytes` (50 MB of sheets). Why our own code:
[ADR-322](../13-adr/adr-322-excel-totals-after-an-edit-are-worked-out-by-our-own-small-evaluator.md). Details:
[engine notes](../../apps/claw-convert-worker/src/engines/office-edit/CLAUDE.md).

## The two heavy engines

`motion` draws a video from a storyboard and `assemble` joins clips into one. Both are `explicit` rows of the matrix (a
format pair never picks them) and file-service asks for them by name through its compose route: the input is the spec as JSON,
every picture, clip or sound is named by its asset id, the output is an MP4. The settings are `convert.motion.*`,
`convert.assemble.*` and `convert.heavy.*`, hosted by file-service like the others (rule 76).

- **Their own line.** A render takes minutes, so these two engines wait in a third gate, `heavy`, never behind the short
  conversions and never in front of them. `convert.heavy.concurrency` is 1: a second heavy job waits (up to
  `convert.heavy.queueWaitMs`) and holds no scratch space while it does.
- **Their own limits.** `jobLimitsFor` gives them `convert.heavy.timeoutMs`, `maxInputBytes`, `maxInputFiles`, `maxOutputBytes`,
  `maxMemoryBytes`, `maxDurationSec` and `maxHeight` instead of the media ones. `convert.motion.*` limits the storyboard itself
  (scenes, seconds, pictures, layers, text, frame rate, animated seconds, pipe size, render time, music level);
  `convert.assemble.*` limits the join. Every limit also has a ceiling that the admin cannot pass.
- **One list.** Styles, scene kinds, shapes, moves and heights live once, in `packages/shared-convert/src/motion/motion.constants.ts`;
  the worker, the spec schema and the checks all read it (`shared-lists.spec.ts` fails on a copy).
- **How it draws.** Each scene is drawn as SVG layers by sharp and written as its own small clip, so a long video never holds
  its frames in memory; ffmpeg then joins the clips with transitions, mixes the voice and the music (drawn video: the music sits at
  `convert.motion.musicPercent`; the join ducks it under the voice) and normalises the loudness. Captions are drawn as one picture per scene, and the drawing keeps its content above the
  caption band. The fonts are in the image (Noto core, CJK, mono and emoji, so Arabic, Hebrew, Thai, Devanagari and CJK all draw).
- **Illustrations and movement.** Words get a picture beside them (above them in tall and square frames, mirrored in Arabic): 27 vector
  drawings of our own (no third-party art) with moving pieces (rain falls, waves flow, gears turn), and specks rise behind every scene without
  a picture of the user's. A scene's `icon` (one emoji, optional in the storyboard form) is its picture, so any subject in any language has
  one: it is set in colour with the Noto Color Emoji font of the image (`glyphPng`; the SVG reader draws emoji as black shapes). A scene
  without one gets the drawing its own words call for most, in the 13 app languages; never a weaker match.
- **One picture, one subject** (`art-plan.utility.ts`, chosen once for the whole video). Scenes with different headings never show the
  same picture: a scene whose picture is already another subject's shows its words alone. The same heading may repeat its picture.
  Words come first: when the picture would cut them or make them smaller than a phone can read, it is left out. A scene
  about death, religion, illness, violence or politics gets no picture, and then neither does the video as a whole
  (`art-sensitive.constants.ts`). A list that still cannot fit drops its last rows; rows never overlap.
- **Stop.** Closing the connection ends the job process group: no ffmpeg is left (proved below).

Measured on 2026-12-24 in the production image with its production limits (2 CPUs, 2 GB, read-only, 512 MB `/tmp`, no network),
made-up content, peak taken from the container's memory counter (it includes `/tmp`).
**The four drawn-video rows are from before the illustrations.** With them, on a loaded PC, one 60 s, 20-scene run took
109 s and 725 MB, an 18 s Arabic run 44 s and 464 MB, a 15 s run 28 s and 394 MB; not measured again on a quiet host.

| Render                                                                          | Seconds                        | Peak memory      |
| ------------------------------------------------------------------------------- | ------------------------------ | ---------------- |
| Drawn video, 9:16, 720p, 15 s, English, captions, voice, music                  | 32                             | 569 MB           |
| The same in Arabic (right to left)                                              | 32                             | 571 MB           |
| Drawn video, 16:9, 720p, 60 s, 19 scenes of every kind                          | 74                             | 899 MB           |
| Six styles, 480p, 15 s                                                          | 12 to 14                       | 340 to 360 MB    |
| Join of four clips of other sizes and rates, one silent, captions, voice, music | 9                              | 389 MB           |
| A 0.7 s data conversion while a 60 s render runs                                | 1.5                            | -                |
| Stop after 12 s of a render                                                     | ended at once, no process left | health: active 0 |

The repeatable proof is `apps/claw-convert-worker/scripts/render-samples.mjs` (see the worker's CLAUDE.md). Still plain: in small square
frames long lists are set small.

Not built: Office to PDF with its layout (needs LibreOffice and more memory), running a user's code, removing a picture's
background.

An answer is `ok: false` with a `FileErrorCode` and its numbers, or `ok: true` with the files, the loss notes, the inputs that
failed and, per output, the inputs it was made from, so the origin of each file is exact.

## Limits

Production has about 4 GB of free memory, so the container is small and hard-limited:

| Limit           | Value                      | Why                                                                     |
| --------------- | -------------------------- | ----------------------------------------------------------------------- |
| Memory          | 2 GB, no swap              | The engine smoke peaks at 330 MiB, 30 jobs sent at once at 1,061 MiB    |
| CPU             | 2                          | A video job cannot starve the stack                                     |
| Processes       | 256                        | A decoder cannot fork without end                                       |
| `oom_score_adj` | 800                        | Under memory pressure the kernel ends this container before any other   |
| Files           | read-only, `/tmp` 512 MB   | Job files live in `/tmp`, are wiped after each job, and count as memory |
| Rights          | no capability, no new ones | Runs as user 1001                                                       |

**A waiting job holds no space.** The worker reads the job's description, waits for a free place, and only then takes the
bytes; the place is given on once the job's files are deleted. So `/tmp` holds the running jobs only: with the defaults two of
50 MB in and 50 MB out and one audio or video job. Until 2026-12-22 the bytes came first, and eight 50 MB jobs at once filled
it: two of them were refused as damaged files. Raising `convert.concurrency` or the size limits needs a larger `/tmp` too.

How many jobs run at once, how many wait, and every size, time and page limit are admin settings.

`tools/__tests__/convert-worker-compose.test.mjs` holds all of this in every compose file.

## Health

health-service cannot reach the worker, so file-service checks it and reports `services.convertWorker` in its own health
answer: `up`, `down`, or `disabled` when `convert.enabled` is off. That becomes the `convert-worker` row on the status
page, under Files, and the `claw_service_up` series. A worker that is down makes file-service `degraded`, never `down`:
uploads and downloads keep working and a conversion answers that the service is unavailable.

## Rollout order

`scripts/deploy-prod.sh` recreates the worker **alone and waits for it to be healthy** before file-service
(`ensure_convert_worker_first`), then file-service alone, then the rest. A worker that does not start ends the
deployment with every other container still running as it was. A rollback removes the container of a release that added
the worker; the empty network stays and is reused. The first release that carries the worker is still run by the deployer
of the release before it, which brings file-service up first; see the
[deployment guide](../08-runtime-devops/deployment-guide.md).

The network `claw-convert-link` is new, and adding one is safe in a staged deployment. Renaming one that is in use is
what took the site down on 2026-12-11 ([deployment lessons](../../memory/deployment-lessons.md)). Two guards:

- `tools/__tests__/compose-networks-are-append-only.test.mjs` fails when an existing production network is renamed,
  removed or changed.
- `node scripts/qa/compose-network-rollout-proof.mjs` rehearses the rollout, the rollback and a second rollout with real
  containers in a throwaway project, and shows that the old mistake still fails there.

Production needs nothing new in `.env`, no database and no manual step for this service.

## Check it

```bash
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" -f apps/claw-convert-worker/Dockerfile -t claw-convert-worker:smoke .
bash scripts/qa/convert-worker-smoke.sh claw-convert-worker:smoke
```

The script starts the image with the production limits and no network, runs every engine once with its real programs, and
fails on any wrong result or on a process killed for memory. The image job of CI runs it whenever the worker or
`packages/shared-convert` changes.

## When it goes wrong

What to do about a failed file card, a busy queue, a stuck job, a scanner that is down and a rollback is in the
[runbook](../11-runbooks/runbook-convert-worker.md), with every `convert.*`, `office-edit.*` and `file.transform.*` setting.

| Symptom                                         | Look at                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Status page: `convert-worker` down              | `docker logs claw-convert-worker`; file-service keeps working without it                          |
| Every conversion answers `ENGINE_UNAVAILABLE`   | `convert.enabled` and the engine's switch in the admin settings, then the worker's health         |
| `BUSY`, with `turnedAway` on the answer         | The queue is full. Raise the job settings only if memory allows it                                |
| `BUSY` without it                               | The job ran out of scratch space while it worked                                                  |
| The container restarts under load               | `docker inspect` for `OOMKilled`; lower the size or job settings before touching the memory limit |
| A deployment stops at "conversion worker first" | The worker's own log is printed there; nothing else was recreated                                 |
