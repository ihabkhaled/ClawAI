# Runbook: file conversions and the convert worker

A user asked the chat to convert, edit, trim, merge or zip a file and it failed, waits or answers strangely; or the status
page shows **File conversion worker** down. What the worker is, its container limits and its network are in the
[service guide](../04-backend/service-guide-convert-worker.md); this page is what to do.

## Which part is it

| The user asked for                                                   | Who does it                       | Where to look                                    |
| -------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------ |
| A change to a file they own (convert, trim, merge, zip, OCR, resize) | file-service, then convert-worker | `docker logs claw-file-service`, then the worker |
| A new file from words, a diagram, a project, a translated document   | file-generation-service           | the `file_generations` table, below              |
| A video or an audio from a platform link                             | live-service                      | `docker logs claw-live-service`                  |
| Send it by email or save it to Drive                                 | workspace-service                 | `docker logs claw-workspace-service`             |

## Health

```bash
# What file-service sees: up, down or disabled (disabled = convert.enabled is off)
docker exec claw-file-service wget --no-check-certificate -qO- https://localhost:4006/api/v1/health
# The worker itself: its engines, running jobs (active) and waiting jobs (queued)
docker exec claw-convert-worker node -e "fetch('http://127.0.0.1:4023/api/v1/health').then(r=>r.text()).then(console.log)"
docker logs --tail 50 claw-convert-worker
docker inspect claw-convert-worker --format '{{.State.Health.Status}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}'
```

The worker is not reachable from the host or from any other service: always go in with `docker exec`. It writes only two kinds
of line, a start line and `job rejected` with an error name. It never logs a file name or content, so the reason for one user's
failure is in the file-service log: `makeAll: action=<action> format=<format> <ok or error code>`.

A worker that is down makes file-service `degraded`, not down. Uploads, downloads and chat keep working.
`docker restart claw-convert-worker` is safe at any time: it has no data, running jobs answer `ENGINE_UNAVAILABLE` and their daily slot goes back.

## The code on the failed file card

| Code                                                                                     | What it means here                                                           | What to do                                                                                                   |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ENGINE_UNAVAILABLE`                                                                     | Worker down or unreachable, or the engine is switched off                    | Check `convert.enabled` and the engine's switch, then health                                                 |
| `BUSY`                                                                                   | A queue or a per-user limit is full, or auth cannot be read                  | See "Busy" below                                                                                             |
| `TIMEOUT`                                                                                | The job passed `convert.timeoutMs` (`convert.image.svgTimeoutMs` for an SVG) | A heavy file, normal. Many of them: check CPU, then the limit                                                |
| `LIMIT_EXCEEDED`                                                                         | The file is over a limit; the card shows limit and size                      | Working as intended. Raise the setting only if memory allows                                                 |
| `PLAN_LIMIT`                                                                             | No slot left today                                                           | [Allowance](../business/plan-allowances.md#files-made-without-ai-per-day-2026-12-22); resets at midnight UTC |
| `SCANNER_UNAVAILABLE`                                                                    | ClamAV did not answer                                                        | See "Scanner down" below                                                                                     |
| `SCAN_REFUSED`                                                                           | The scan refused the input or the result                                     | Do not work around it. Read the scan reason in the file-service log                                          |
| `VERIFY_FAILED`                                                                          | The result was made but did not pass its check                               | An engine bug. Reproduce it in the smoke image with a made-up file of the same kind. Nothing was delivered   |
| `CONVERSION_FAILED`                                                                      | The program failed on this file                                              | Try another file of the same format. If all fail, switch the engine off and fix it                           |
| `STORAGE_FAILED`                                                                         | The result could not be stored                                               | Disk space and the file-service database                                                                     |
| `UNSUPPORTED_FORMAT`, `UNSUPPORTED_SOURCE`                                               | Not in the capability matrix                                                 | Working as intended ([skill](../../skills/add-a-file-engine-or-format.md) to add one)                        |
| `PASSWORD_REQUIRED`, `WRONG_PASSWORD`, `PROTECTED_CONTENT`, `SOURCE_CORRUPT`, `XFA_FORM` | The user's file                                                              | Nothing on our side                                                                                          |

A failed job never uses a daily slot. After `auth.fileFailuresPerHour` failed jobs in an hour (30 by default) the user is refused until the
hour has passed. There is no fallback to a `.txt` file: if someone sees one, that is a bug.

## Busy

The worker has two lines: one for ordinary jobs and one for audio and video. Both are in memory, so **nothing in the worker can be
stuck after a restart**, and a job whose caller hung up is killed at once.

1. Read `active` and `queued` in the worker's health. `queued` near `convert.queueMaxDepth` for minutes means real load.
2. file-service lets requests wait for their turn first; its log says `wait: a request waits for a place, N before it` and `wait: no place, service_full`.
   One user only: `file.transform.maxConcurrentPerUser` and `file.transform.maxWaitingPerUser`. Everybody: `file.transform.maxConcurrent`,
   `file.transform.maxWaiting` and `file.transform.maxWaitMs`, then the two worker lines.
3. Check whether auth-service answers. When a user's permissions cannot be read, file-service refuses with `BUSY` on purpose.
4. Look at memory (`docker stats --no-stream claw-convert-worker`) before you raise anything.

## Stuck jobs

- **Worker job.** It cannot stay stuck: the whole process tree is killed at `convert.timeoutMs`, above `convert.maxMemoryBytes`,
  or when file-service hangs up. If `active` stays above zero for longer than the timeout, restart the worker and report it.
- **"Already running" for a job that is not.** The marks of running jobs live in file-service's memory. They end with the
  job; a file-service restart clears them.
- **A new file that never finishes.** These jobs are rows, so they survive a restart, and the service cleans up by itself every
  `filegen.queuePollSeconds`: a dead job is started again up to `filegen.maxJobAttempts` times, then failed; a job that waited
  longer than `filegen.maxQueueMinutes` is failed. Look, do not edit:

  ```bash
  docker exec claw-pg-file-generations psql -U claw -d claw_file_generations -c "
    select id, kind, format, status, error_code, created_at, started_at from file_generations
    where status not in ('COMPLETED','FAILED','TIMED_OUT','CANCELLED') order by created_at limit 20;"
  ```

  Rows older than the limits that stay there mean the sweep itself fails: look for `sweep:` in
  `docker logs claw-file-generation-service`, and check that database and auth-service answer.

- **A daily slot that looks lost.** A slot held by a job that died is freed after `auth.fileReservationStaleSeconds` (one hour by
  default), on the user's next request. Keep that number above the longest job.

## Limits

All of them are admin settings, on `/admin/settings/file` ([how to change and undo one](runbook-registry-settings.md)). They travel
with each job, so a change applies to the next job, within about a minute, with no restart. Defaults that matter:

| Setting                                             | Default           | Note                                                        |
| --------------------------------------------------- | ----------------- | ----------------------------------------------------------- |
| `convert.concurrency` / `convert.media.concurrency` | 2 / 1             | Ordinary jobs / audio and video jobs at once                |
| `convert.queueMaxDepth`, `convert.queueWaitMs`      | 8, 60 s           | Then `BUSY`                                                 |
| `convert.timeoutMs`                                 | 120 s             | Per job                                                     |
| `convert.image.svgTimeoutMs`                        | 40 s              | A job that draws an SVG                                     |
| `convert.maxMemoryBytes`                            | 1 GiB             | Per job                                                     |
| `convert.maxInputBytes`, `convert.maxOutputBytes`   | 50 MiB each       | file-service never stores a result above its own file limit |
| Video length, size, height                          | 60 s, 25 MiB, 720 | `convert.video.*`                                           |
| Audio length, size                                  | 300 s, 15 MiB     | `convert.audio.*`                                           |
| `convert.audio.maxCues`                             | 5,000             | Lines of a subtitle file made from audio                    |
| `file.transform.maxFormats`                         | 4                 | Formats made in one request                                 |
| `file.transform.maxWaitMs`                          | 60 s              | How long one request waits for its turn, then `BUSY`        |
| `file.transform.maxWaiting`, `maxWaitingPerUser`    | 60, 4             | Requests that may wait: all users, one user                 |
| `office-edit.maxCalculatedFormulas`                 | 50,000            | Formulas worked out again after an Excel edit; 0 turns off  |
| `office-edit.maxCalculationMs`, `...Bytes`          | 5 s, 50 MiB       | Time and sheet data for that work                           |

**Do the memory sum before raising one.** The container has 2 GB and no swap. Jobs at once times `convert.maxMemoryBytes` is
already above that with the defaults, which works because real jobs use far less. If the container is killed for memory
(`oom=true`, a rising restart count, or `oom` lines in the server's kernel log), lower the jobs at once or the size limits. Do not raise the container's memory: the server has none to spare.

<!-- settings-table:start -->

## Every setting

The list below is read from the settings files on 2026-12-22 (`packages/shared-convert/src/settings/*.settings.ts` and
`apps/claw-file-service/src/modules/file-transform/settings/file-transform.settings.ts`). If it and the admin page disagree, the
admin page is right: an administrator may have changed a value. A job never gets a number above the top of its range, even from a caller.

### The worker (all engines)

| Setting                     | Default           | Range                    | Meaning                                                                             |
| --------------------------- | ----------------- | ------------------------ | ----------------------------------------------------------------------------------- |
| `convert.concurrency`       | 2 jobs            | 1 to 8                   | Non-media jobs at once.                                                             |
| `convert.queueMaxDepth`     | 8 jobs            | 0 to 100                 | Jobs that may wait for a free slot; further ones are answered "busy".               |
| `convert.queueWaitMs`       | 60 s              | 1 s to 600 s             | Longest wait for a free slot before "busy".                                         |
| `convert.timeoutMs`         | 120 s             | 1 s to 900 s             | Wall-clock limit of one job; the whole process tree is killed after it.             |
| `convert.maxInputBytes`     | 50 MiB            | 1 MiB to 200 MiB         | Total size of the files one job may read.                                           |
| `convert.maxInputFiles`     | 20 files          | 1 to 200                 | Files one job reads.                                                                |
| `convert.maxOutputBytes`    | 50 MiB            | 1 MiB to 200 MiB         | Total size of the files one job may produce.                                        |
| `convert.maxOutputFiles`    | 20 files          | 1 to 200                 | Files one job produces.                                                             |
| `convert.maxMemoryBytes`    | 1024 MiB          | 128 MiB to 2000 MiB      | Memory one job may use; above it the job is killed. Keep below the container limit. |
| `convert.maxPages`          | 500 pages         | 1 to 5,000               | Pages of one document.                                                              |
| `convert.maxPixels`         | 40,000,000 pixels | 1,000,000 to 100,000,000 | Pixels of one decoded image or video frame.                                         |
| `convert.maxEntries`        | 1,000 entries     | 1 to 20,000              | Entries of one archive, or items of a similar listing.                              |
| `convert.media.concurrency` | 1 job             | 1 to 4                   | Audio and video jobs at once.                                                       |

Switches, on by default: `convert.enabled`.

### PDF

| Setting                                   | Default           | Range        | Meaning                                                              |
| ----------------------------------------- | ----------------- | ------------ | -------------------------------------------------------------------- |
| `convert.pdf.renderDpi`                   | 150 dots per inch | 36 to 300    | Resolution of page images made from a PDF.                           |
| `convert.pdf.compress.minSavingPercent`   | 5 percent         | 1 to 50      | A PDF made smaller by less than this is not delivered as compressed. |
| `convert.pdf.compress.imageEdgeMediumPx`  | 2,000 pixels      | 500 to 8,000 | Longest side of a picture in a PDF compressed at medium quality.     |
| `convert.pdf.compress.imageEdgeLowPx`     | 1,200 pixels      | 300 to 8,000 | Longest side of a picture in a PDF compressed at low quality.        |
| `convert.pdf.compress.imageQualityMedium` | 65 percent        | 1 to 100     | Encoding quality of pictures in a PDF compressed at medium quality.  |
| `convert.pdf.compress.imageQualityLow`    | 40 percent        | 1 to 100     | Encoding quality of pictures in a PDF compressed at low quality.     |
| `convert.pdf.watermark.maxChars`          | 100 characters    | 1 to 500     | Longest text of a watermark.                                         |
| `convert.pdf.watermark.opacityPercent`    | 20 percent        | 5 to 60      | How strongly a watermark covers the page.                            |

Switches, on by default: `convert.pdf.enabled`, `convert.pdf.password.enabled`, `convert.pdf.forms.enabled`, `convert.pdf.export.enabled`.

### Images

| Setting                                 | Default            | Range                    | Meaning                                                                        |
| --------------------------------------- | ------------------ | ------------------------ | ------------------------------------------------------------------------------ |
| `convert.image.maxOutputEdgePx`         | 8,192 pixels       | 256 to 16,000            | Longest side of a produced image.                                              |
| `convert.image.maxFrames`               | 300 frames         | 1 to 2,000               | Most frames of an animation a job accepts.                                     |
| `convert.image.maxTotalPixels`          | 100,000,000 pixels | 1,000,000 to 400,000,000 | Frames times frame area of one animated image.                                 |
| `convert.image.maxUpscaleFactor`        | 4 times            | 1 to 16                  | Most a picture may be enlarged.                                                |
| `convert.image.targetSearchSteps`       | 8 tries            | 2 to 12                  | Encodes tried to reach a requested file size.                                  |
| `convert.image.svgMaxBytes`             | 1 MiB              | 1,024 to 10 MiB          | Largest SVG read.                                                              |
| `convert.image.svgMaxElements`          | 5,000 elements     | 10 to 100,000            | Most elements of one SVG, counting every copy made by <use>.                   |
| `convert.image.svgTimeoutMs`            | 40 s               | 5 s to 120 s             | Wall-clock limit of a job that draws an SVG; never above the limit of any job. |
| `convert.image.qrDefaultSizePx`         | 1,024 pixels       | 128 to 4,096             | Width of a QR image when none is asked for.                                    |
| `convert.image.qrMaxBytes`              | 1,500              | 16 to 2,331              | Longest text put in one QR code.                                               |
| `convert.image.qualityLow`              | 40 percent         | 1 to 100                 | "Low quality" encoding.                                                        |
| `convert.image.qualityMedium`           | 65 percent         | 1 to 100                 | "Medium quality" encoding.                                                     |
| `convert.image.qualityHigh`             | 85 percent         | 1 to 100                 | "High quality" and default lossy encoding.                                     |
| `convert.image.watermarkMaxChars`       | 100 characters     | 1 to 500                 | Longest text of a watermark on a picture.                                      |
| `convert.image.watermarkOpacityPercent` | 45 percent         | 5 to 90                  | How strongly a watermark covers a picture.                                     |

Switches, on by default: `convert.image.enabled`, `convert.image.qrEnabled`, `convert.image.svgEnabled`, `convert.image.iconsEnabled`, `convert.image.pdfEnabled`.

### Reading scans and photos

| Setting                        | Default    | Range        | Meaning                                                                                 |
| ------------------------------ | ---------- | ------------ | --------------------------------------------------------------------------------------- |
| `convert.ocr.maxPages`         | 20 pages   | 1 to 200     | Most pages one job reads. More is refused.                                              |
| `convert.ocr.pageTimeoutMs`    | 30 s       | 5 s to 300 s | Longest one recognition pass of a page may take.                                        |
| `convert.ocr.minConfidence`    | 40 percent | 0 to 100     | Below this average confidence no file is delivered.                                     |
| `convert.ocr.warnConfidence`   | 80 percent | 0 to 100     | Pages and cells below this confidence are reported as uncertain.                        |
| `convert.ocr.numberConfidence` | 98 percent | 60 to 100    | Arabic and Persian numbers read below this confidence are listed for the user to check. |
| `convert.ocr.dpi`              | 300 dpi    | 150 to 400   | Density PDF pages are read at.                                                          |

Switches, on by default: `convert.ocr.enabled`, `convert.ocr.searchablePdf.enabled`, `convert.ocr.table.enabled`.

### Audio

| Setting                           | Default       | Range            | Meaning                                                                          |
| --------------------------------- | ------------- | ---------------- | -------------------------------------------------------------------------------- |
| `convert.audio.maxSources`        | 10 files      | 2 to 20          | Most audio files one job may join or convert.                                    |
| `convert.audio.minSpeedPercent`   | 50 percent    | 25 to 100        | Slowest speed a job may ask for.                                                 |
| `convert.audio.maxSpeedPercent`   | 300 percent   | 100 to 400       | Fastest speed a job may ask for.                                                 |
| `convert.audio.maxGainDb`         | 30 dB         | 1 to 60          | Largest volume change, up or down.                                               |
| `convert.audio.bitrateKbps`       | 192 kbps      | 64 to 320        | Bitrate of lossy audio output when nothing smaller was asked for.                |
| `convert.audio.mediumBitrateKbps` | 128 kbps      | 48 to 256        | Bitrate when a smaller file is asked for.                                        |
| `convert.audio.lowBitrateKbps`    | 64 kbps       | 32 to 128        | Bitrate when the smallest file is asked for.                                     |
| `convert.audio.minBitrateKbps`    | 32 kbps       | 8 to 96          | Lowest bitrate used to reach a target size; below it the request is refused.     |
| `convert.audio.lastCueSec`        | 4 seconds     | 1 to 30          | How long a subtitle line stays when the transcript gives it no end time.         |
| `convert.audio.maxCues`           | 5,000 entries | 100 to 50,000    | Most lines one subtitle file may have. A longer file is refused with the number. |
| `convert.audio.maxDurationSec`    | 300 seconds   | 1 to 7,200       | Longest audio a job accepts.                                                     |
| `convert.audio.maxInputBytes`     | 15 MiB        | 1 MiB to 200 MiB | Largest audio file a job accepts.                                                |

Switches, on by default: `convert.audio.extract.enabled`, `convert.audio.trim.enabled`, `convert.audio.merge.enabled`, `convert.audio.volume.enabled`, `convert.audio.speed.enabled`, `convert.audio.compress.enabled`, `convert.audio.subtitles.enabled`, `convert.audio.mp3.enabled`, `convert.audio.wav.enabled`, `convert.audio.m4a.enabled`, `convert.audio.ogg.enabled`, `convert.audio.opus.enabled`, `convert.audio.flac.enabled`, `convert.audio.enabled`.

### Video and slideshows

| Setting                                   | Default              | Range            | Meaning                                                                    |
| ----------------------------------------- | -------------------- | ---------------- | -------------------------------------------------------------------------- |
| `convert.video.maxDurationSec`            | 60 seconds           | 1 to 1,800       | Longest video a job accepts.                                               |
| `convert.video.maxInputBytes`             | 25 MiB               | 1 MiB to 200 MiB | Largest video a job accepts.                                               |
| `convert.video.maxHeight`                 | 720 pixels           | 144 to 2,160     | Tallest video a job produces.                                              |
| `convert.slideshow.maxImages`             | 20 pictures          | 1 to 200         | Pictures one slideshow video may use.                                      |
| `convert.slideshow.minSecondsPerImage`    | 1 seconds            | 1 to 10          | Shortest time a picture may show; a request that needs less is refused.    |
| `convert.video.merge.maxInputs`           | 10 files             | 2 to 30          | Videos or pictures one joined video may use.                               |
| `convert.video.gif.maxDurationSec`        | 15 seconds           | 1 to 60          | Longest GIF.                                                               |
| `convert.video.gif.maxWidth`              | 640 pixels           | 100 to 1,280     | Widest GIF.                                                                |
| `convert.video.gif.fps`                   | 12 frames per second | 1 to 30          | GIF frame rate.                                                            |
| `convert.video.frames.max`                | 20 pictures          | 1 to 200         | Stills from one video.                                                     |
| `convert.video.split.maxParts`            | 20 files             | 2 to 200         | Parts of one split.                                                        |
| `convert.video.compress.minKbps`          | 80 kbit/s            | 20 to 1,000      | Quality floor when compressing to a size; below it the request is refused. |
| `convert.video.minSpeedPercent`           | 25 percent           | 10 to 100        | Slowest speed a job may ask for.                                           |
| `convert.video.maxSpeedPercent`           | 400 percent          | 100 to 1,000     | Fastest speed a job may ask for.                                           |
| `convert.video.slideshow.secondsPerImage` | 3 seconds            | 1 to 30          | How long each picture shows in a slideshow video.                          |
| `convert.video.subtitles.maxBytes`        | 1 MiB                | 1,024 to 4 MiB   | Largest subtitle file read.                                                |

Switches, on by default: `convert.video.enabled`, `convert.slideshow.audio.enabled`, `convert.video.convert.enabled`, `convert.video.trim.enabled`, `convert.video.merge.enabled`, `convert.video.compress.enabled`, `convert.video.edit.enabled`, `convert.video.gif.enabled`, `convert.video.frames.enabled`, `convert.video.audio.enabled`, `convert.video.subtitles.enabled`, `convert.video.slideshow.enabled`.

### Data files

| Setting                         | Default         | Range            | Meaning                                             |
| ------------------------------- | --------------- | ---------------- | --------------------------------------------------- |
| `convert.data.maxRows`          | 200,000 rows    | 1 to 1,000,000   | Rows of one table.                                  |
| `convert.data.maxColumns`       | 500 columns     | 1 to 16,000      | Columns of one table.                               |
| `convert.data.maxCells`         | 1,000,000 cells | 1 to 5,000,000   | Cells or values held in memory by one job.          |
| `convert.data.maxTables`        | 50 tables       | 1 to 500         | Sheets or tables of one file.                       |
| `convert.data.maxDepth`         | 64 levels       | 1 to 500         | Nesting depth of a document.                        |
| `convert.data.maxInflatedBytes` | 100 MiB         | 1 MiB to 500 MiB | Uncompressed size of a spreadsheet or Parquet file. |
| `convert.data.maxAliasCount`    | 100 aliases     | 0 to 1,000       | YAML alias expansions allowed in one document.      |

Switches, on by default: `convert.data.enabled`, `convert.data.odsEnabled`, `convert.data.parquetEnabled`, `convert.data.sqlEnabled`, `convert.data.csvBom`.

### Office files (edit in place)

| Setting                             | Default         | Range            | Meaning                                                                                               |
| ----------------------------------- | --------------- | ---------------- | ----------------------------------------------------------------------------------------------------- |
| `office-edit.maxOperations`         | 500 operations  | 1 to 5,000       | Most changes one edit of an Office file may make.                                                     |
| `office-edit.maxInflatedBytes`      | 200 MiB         | 1 MiB to 500 MiB | Largest unpacked size of an Office file that may be edited.                                           |
| `office-edit.maxCalculatedFormulas` | 50,000 formulas | 0 to 500,000     | Most spreadsheet formulas worked out again after an edit. The rest is left for Excel; 0 turns it off. |
| `office-edit.maxCalculationMs`      | 5 s             | 100 ms to 60 s   | Longest time one edit spends on working formulas out again. The rest is left for Excel.               |
| `office-edit.maxCalculationBytes`   | 50 MiB          | 1 MiB to 200 MiB | Most sheet data read to work formulas out again after an edit. Above it they are left for Excel.      |

Switches, on by default: `office-edit.enabled`.

### Archives

| Setting                               | Default     | Range        | Meaning                                                                   |
| ------------------------------------- | ----------- | ------------ | ------------------------------------------------------------------------- |
| `convert.archive.maxCompressionRatio` | 1,000 ratio | 10 to 10,000 | An archive that unpacks to more than this many times its size is refused. |

Switches, on by default: `convert.archive.enabled`, `convert.archive.rarOpenEnabled`, `convert.archive.tarOutputEnabled`.

### Comparing files

| Setting                          | Default           | Range            | Meaning                                                        |
| -------------------------------- | ----------------- | ---------------- | -------------------------------------------------------------- |
| `convert.compare.maxDifferences` | 2,000 differences | 1 to 5,000       | Most differences one report lists; more is refused, never cut. |
| `convert.compare.maxLines`       | 50,000 lines      | 1 to 500,000     | Longest text or document, in lines, that is compared.          |
| `convert.compare.maxTextBytes`   | 20 MiB            | 1 MiB to 100 MiB | Most text read out of one document.                            |

Switches, on by default: `convert.compare.enabled`.

### Mail merge

| Setting                              | Default          | Range            | Meaning                                     |
| ------------------------------------ | ---------------- | ---------------- | ------------------------------------------- |
| `convert.mailMerge.maxRows`          | 100 rows         | 1 to 2,000       | Rows of one mail merge.                     |
| `convert.mailMerge.maxFields`        | 50 fields        | 1 to 500         | Different placeholders.                     |
| `convert.mailMerge.maxPlaceholders`  | 500 placeholders | 1 to 5,000       | Placeholders written in one template.       |
| `convert.mailMerge.maxValueChars`    | 2,000 characters | 1 to 30,000      | Longest cell value written into a document. |
| `convert.mailMerge.maxTemplateBytes` | 5 MiB            | 1,024 to 50 MiB  | Largest template file.                      |
| `convert.mailMerge.maxInflatedBytes` | 50 MiB           | 1 MiB to 200 MiB | Largest unpacked size of a Word template.   |

Switches. **Off by default:** `convert.mailMerge.enabled`, `convert.mailMerge.combinedEnabled`, `convert.mailMerge.allowEmptyValues`.

### Requests (file-service)

| Setting                               | Default     | Range         | Meaning                                                                                                                                                                                                                                                       |
| ------------------------------------- | ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file.transform.maxFormats`           | 4 formats   | 1 to 8        | How many output formats one request may ask for. Each one is made as its own job and takes its own daily file slot. More than this is refused with the number.                                                                                                |
| `file.transform.maxConcurrent`        | 8 requests  | 1 to 32       | How many conversion requests this service works on at once, for all users together. Further ones wait for their turn, first come first served, and take no daily slot while they wait.                                                                        |
| `file.transform.maxConcurrentPerUser` | 2 requests  | 1 to 10       | How many conversion requests one user may have running at once, so one account cannot take every place. Further ones of that user wait, and other users go before them.                                                                                       |
| `file.transform.maxWaitMs`            | 60 s        | 0 ms to 180 s | How long a conversion request waits for its turn before the user is told the service is busy. The wait, the conversion and its checks must together stay below the 9 minutes a chat answer waits for its files. 0 answers "busy" at once. 60,000 is 1 minute. |
| `file.transform.maxWaiting`           | 60 requests | 0 to 500      | How many conversion requests may wait for their turn, for all users together. The next one is answered "busy" at once.                                                                                                                                        |
| `file.transform.maxWaitingPerUser`    | 4 requests  | 0 to 50       | How many conversion requests of one user may wait for their turn, so one account cannot fill the line. The next one is answered "busy" at once.                                                                                                               |
| `file.transform.replayMinutes`        | 60 minutes  | 5 to 1,440    | How long the answer of a finished conversion is kept, so a repeated delivery of the same request gets the same files instead of making and counting them twice.                                                                                               |

Switches, on by default: `file.transform.platformSourcesEnabled`.
<!-- settings-table:end -->

Links from video platforms have their own settings on `/admin/settings/platform-media`, sending has `delivery.*` on
`/admin/settings/delivery`, and new files have `filegen.*` on `/admin/settings/filegen`.

## Switch something off

Fastest containment, no deploy. The chat stops offering it within about two minutes and answers honestly in the meantime.

| Off                                 | Setting                                                                                                                                                                                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every conversion                    | `convert.enabled`. Health shows `disabled`                                                                                                                                                                                                                |
| One engine                          | `convert.archive.enabled`, `convert.audio.enabled`, `convert.compare.enabled`, `convert.data.enabled`, `convert.image.enabled`, `convert.mailMerge.enabled`, `convert.ocr.enabled`, `office-edit.enabled`, `convert.pdf.enabled`, `convert.video.enabled` |
| One part of an engine               | Search the engine's name on the page: single formats, RAR opening, OCR languages, slideshows and more                                                                                                                                                     |
| Links from video platforms          | `platform-media.enabled`, or one format of it (`mp3Enabled`, `m4aEnabled`, `mp4Enabled`)                                                                                                                                                                  |
| Converting a platform link in place | `file.transform.platformSourcesEnabled`                                                                                                                                                                                                                   |
| Email / Drive                       | `delivery.email_enabled`, `delivery.drive_enabled`                                                                                                                                                                                                        |
| Diagrams / projects / translation   | `visuals.enabled`, `project.enabled`, `doctranslate.enabled`                                                                                                                                                                                              |

A newly found hole in a decoder (ffmpeg, poppler, tesseract, 7-Zip): switch its engine off first, then update the image.

## Scanner down

file-service scans every input and every result with ClamAV. When ClamAV is down, the job waits for it for a short time and then
fails with `SCANNER_UNAVAILABLE`: nothing is stored, results already made in the same request are thrown away, and the slot goes back.
The worker has no scanner and nothing to fix. Repair ClamAV with [its runbook](runbook-clamav-unreachable.md), then ask the user to
retry. Never switch the scan off to get conversions back.

## First deploy

Do these in order. Production needs no new `.env` line for the worker.

1. **Ship the first release: the new `scripts/deploy-prod.sh` and the new enum values, nothing else.** It is needed for two reasons:
   - a deployment runs the deployer that was on the server's disk when it started, so the new steps must be there before the feature;
   - after it, auth-service and file-generation-service can read the feature's rows (migrations `20261222100000_add_file_transform_feature`
     and `20261222110000_file_studio_formats_and_kinds`), so a rollback of the feature needs nobody.

   **Push the feature only when `cat .deploy/deployed-sha` on the server shows that first release.** Two quick pushes can end in one
   deployment. The way back would then go past the first release, and the SQL files under "Rollback" would be needed.

2. Release the feature. The new deployer starts ClamAV if it changed, then `convert-worker` alone until it is healthy, then
   file-service alone, then the rest. auth-service adds the `FILE_TRANSFORM` plan numbers through its migrations.
3. Check: the health commands above; the status page shows the worker up; `/admin/settings/file` lists the `convert.*` keys;
   `/admin/plans` shows the daily count of files made without AI.
4. With the QA user, in a new chat: attach a PNG and send "jpg", attach a PDF and send "word", send "make me an excel of my
   expenses". Open every file. Check that the first one took one slot.
5. Watch `docker stats` and the worker's `restarts` count for the first hour.

## Rollback

1. **Try a switch first** (above). It is quicker than a deploy and loses nothing.
2. On purpose, on the server, in the deploy folder:

   ```bash
   CLAW_DEPLOY_ALLOW_ROLLBACK=1 CLAW_DEPLOY_TRIGGER=manual bash scripts/deploy-prod.sh <older commit>
   ```

3. **One release back: nothing to run by hand.** The automatic rollback of a failed feature release lands on the first release, whose
   database clients know the new values: every plan, allowance, usage row and file is read as it is. That release shows and downloads a
   file in a new format under its own name, and answers 409 when asked to make it again. A file job that was not finished waits until
   the feature is back.
4. **Further back, to before the first release (only on a database Prisma 8 has not signed): run two SQL files by hand, at once.** The deployer never runs them; it prints
   `THE OLDER IMAGE CANNOT READ the rows` with their names. Until they have run, those images fail on every query that meets a new value
   (`Value 'FILE_TRANSFORM' not found in enum`):
   - auth-service reads **no plan at all**, so no paid feature works, and the admin usage page fails;
   - file-generation-service fails the file list, card and download of each user who made one of the new formats.

   Run them once the older containers are up (a newer one that restarts would apply the migrations again). `<feature commit>` is the
   release you left; the deployer prints it:

   ```bash
   git show <feature commit>:scripts/rollback/20261222100100_plan_file_transform_allowance.sql \
     | docker exec -i claw-pg-auth psql -U claw -d claw_auth -1 -v ON_ERROR_STOP=1

   git show <feature commit>:scripts/rollback/20261222120000_file_studio_kinds_and_settings.sql \
     | docker exec -i claw-pg-file-generations psql -U claw -d claw_file_generations -1 -v ON_ERROR_STOP=1
   ```

   Each is one transaction, is safe to run twice and needs no restart. Use the names in the production `.env` if `PG_AUTH_*` or
   `PG_FILE_GENERATIONS_*` change them. **Nothing is lost.** The rows wait in `rolled_back_*` tables and the next release puts them
   back: an administrator's own number for the allowance, what each user has used today, and each file's format, name and content.
   Until then a file in a new format still downloads, as `book.epub.txt` (take `.txt` off), and cannot be rebuilt.

5. The other migrations only add columns and tables. They stay, and older images ignore them.
   The empty network `claw-convert-link` stays and is used again.

## Prove a fix

The two commands in the [service guide](../04-backend/service-guide-convert-worker.md#check-it) build the image and run every engine
with the production limits and no network. Run them for any change to the worker or its image.
