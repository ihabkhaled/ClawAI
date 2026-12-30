# claw-convert-worker

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../rules/65-akinator-runs-on-every-change.md)).**

The one place existing user bytes are decoded (file studio, slice S11). Plain Node, no NestJS, no database, no
secret, no internet. Port 4023, internal network only. claw-file-service is the only caller; settings, limits,
the frame and the client live in [`packages/shared-convert`](../../packages/shared-convert/CLAUDE.md).

## Layout

| Path                              | What                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/engines/index.ts`            | `ENGINE_LOADERS`: one lazy loader per engine id; it receives the job's setting values                                          |
| `src/engines/<name>/`             | An engine (`FileEngine` from the shared contract)                                                                              |
| `src/engines/motion/`             | **Heavy.** A storyboard (JSON) drawn into one MP4: `scenes/` draws, `styles/` is the one table of looks, ffmpeg joins          |
| `src/engines/assemble/`           | **Heavy.** Clips, voice and music joined into one MP4: one size and rate, dips between clips, ducked music, burned captions    |
| `src/core/http/`                  | `GET /api/v1/health`, `POST /api/v1/jobs`                                                                                      |
| `src/core/jobs/`                  | One forked process per job, queue gate, output verification                                                                    |
| `src/core/process/`               | `runTool`: argument arrays, no shell, clean environment, time, output and memory caps, kill tree                               |
| `src/core/media/`                 | `ffmpegInput`, `runFfmpeg`, `probeMedia` (local files only, demuxer allow-list), `readableCopy` (leaves unreadable tracks out) |
| `src/core/testing/job.fixture.ts` | `testJob()` for engine tests                                                                                                   |

## Rules for engine owners

1. Inputs are `job.inputs[i].path`; write every output inside `job.scratchDir`. Name files yourself.
2. Start programs only with `runTool(ExternalTool.X, args, ...)`. Never put a user's or model's text in `args`;
   never build a command string. Passwords (`job.secrets`) go through a `0600` file (`qpdf --password-file`) or
   `ToolRequest.stdin` (`7zz`), never argv, a log or an error text.
3. Obey every `job.limits` value and refuse with the number. Check pages, pixels, entries and duration **before**
   decoding everything. The worker checks time, memory, output count and size, and magic bytes.
4. Return `ok: true` only after reopening the output. Otherwise an honest `FileErrorCode`. Never a junk file.
5. No network. Never let a parser follow a reference out of the file (SVG, playlists, XML entities).
   XML: a DOCTYPE or ENTITY is refused before parsing, and each `DOMParser` passes `onError` and catches its
   throw (SVG refuses warnings too, office readers allow them). `engines/__tests__/xml-hostile.spec.ts` holds the cases.
6. No new npm package: everything is installed (images `sharp`, `@resvg/resvg-js`, `qrcode`; PDF `pdf-lib`,
   `pdfjs-dist`; sheets and data `read-excel-file`, `write-excel-file`, `csv-parse`, `csv-stringify`, `yaml`,
   `smol-toml`, `fast-xml-parser`, `@xmldom/xmldom`, `hyparquet`, `hyparquet-writer`; office containers
   `jszip`, `docx`; archives `yauzl`, `yazl`, `tar-stream`; text `iconv-lite`, `chardet`,
   `file-type`). `pptxgenjs` is used by the smoke script and a test only. Programs: `ffmpeg`, `ffprobe`, `qpdf`, `pdftotext`,
   `pdftoppm`, `pdfinfo`, `pdfimages`, `tesseract`, `7zz`, `bsdtar`, `heif-convert`.
7. ffmpeg and tesseract: pass `-threads 1` / a small value; the memory cap (RLIMIT_DATA) counts every thread's buffers.
8. Limits and on/off switches go to `packages/shared-convert/src/settings/<name>.settings.ts` (rules/76). Build the
   engine with `create<Name>Engine(values)`; the values come with each job. Off answers `ENGINE_UNAVAILABLE`.
9. Set `sources` on an output made from some of the inputs only, so its provenance is exact.
10. What `supports()` accepts must match the capability matrix in shared-types (`__tests__/matrix.spec.ts`).

## The heavy line (drawn and joined videos)

`motion` and `assemble` are the only engines that work for minutes. They have **their own gate** (`state.heavyGate`, `isHeavyEngine`
in shared-convert), so a long render never holds up a short conversion, and a short conversion never waits for it; two heavy
jobs queue behind each other (`convert.heavy.concurrency`, default 1). Their size, time, memory, input-file and height limits
are `convert.heavy.*` (the job's limits); each engine adds its own `convert.motion.*` / `convert.assemble.*` numbers. Both are
asked for **by name** (`explicit` rows in `matrix/compose.ts`, never picked by a format pair), only by file-service's compose
route, with the storyboard or the join plan as input 0 (JSON) and every other input named with its asset id.
The shapes, heights, frame rates, styles, scene kinds and moves are **one list** in `packages/shared-convert/src/motion`;
`engines/motion/__tests__/shared-lists.spec.ts` fails when a table in the worker has another set.

## Order of a job

Header, place in the line, bytes, run, answer, delete, give the place on (`src/core/http/job-handler.ts`). Keep it: `/tmp` is
512 MB of memory, and jobs that wait with their bytes in it make the running ones fail. Each transfer has its own time limit there,
because Node's `requestTimeout` would also count the wait.

## Licences

npm packages are MIT, ISC, BSD, Apache-2.0, 0BSD or Unlicense, except `@resvg/resvg-js` (MPL-2.0) and
sharp's libvips (LGPL-3.0, dynamically linked); `jszip` is used under its MIT option. Debian programs run as
separate processes and are not linked: ffmpeg and poppler are GPL builds, qpdf and tesseract
Apache-2.0, libheif LGPL, libarchive BSD, 7zip LGPL (no RAR codec; open RAR with `bsdtar`). Images pushed to a
third party carry GPL source obligations. H.264/AAC patents are the owner's open question.
`exceljs` was rejected: its `unzipper` has a high zip-slip advisory.

## Tests and real-binary checks

Unit tests, only your own folder:

```bash
cd apps/claw-convert-worker && npx vitest run src/engines/<name> --maxWorkers=1
```

The programs above exist only in the image. Build the `system` stage once (it copies no source), then run a
throwaway container with no network and your own made-up files mounted:

```bash
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" -f apps/claw-convert-worker/Dockerfile --target system -t claw-convert-system .
MSYS_NO_PATHCONV=1 docker run --rm --network none --read-only --tmpfs /tmp \
  -v "<your fixtures dir>:/data:ro" claw-convert-system \
  ffmpeg -v error -protocol_whitelist file,pipe -i file:/data/in.mp4 -t 1 -f null -
```

`node scripts/qa/file-studio/run-worker-cases.mjs <family> --image <image>` ends with a check of what is left behind: peak memory,
OOM kills, job directories and any worker program still running, read from `/proc` inside the container (the image has no
`pgrep`). `--plant-tool` leaves a real ffmpeg running first, and the run must then FAIL: it checks the check.

Every engine end to end, with the production limits: build the whole image and run the smoke script. It makes its
own files, talks to the worker over the real protocol, and exits 1 on any failure:

```bash
docker build --build-arg NODE_VERSION="$(cat .nvmrc)" -f apps/claw-convert-worker/Dockerfile -t claw-convert-worker:smoke .
docker run -d --name claw-convert-smoke --read-only --tmpfs /tmp:size=512m --memory 2g --memory-swap 2g --cpus 2 \
  --pids-limit 256 --cap-drop ALL --security-opt no-new-privileges --network none claw-convert-worker:smoke
MSYS_NO_PATHCONV=1 docker exec -i -w /app claw-convert-smoke node --input-type=module - \
  < apps/claw-convert-worker/scripts/smoke.mjs
docker rm -f claw-convert-smoke
```

Real renders of the two heavy engines, with made-up pictures, tones and clips, Stop, the short-line check, seconds and
peak memory, in the same container: `apps/claw-convert-worker/scripts/render-samples.mjs` (header says how; `ONLY=en15,ar15,wide60,join,styles,lane,stop`).
Look at the contact sheets it writes: a person must see the frames (rule 65). Vitest inside the image: copy `/app` of the
`builder` stage onto the `system` image and mount `tools/`; `npx` is not in the image, call `node /app/node_modules/vitest/vitest.mjs run`.

The specs that need `qpdf`, poppler or `7zz` skip on Windows. Run them with the `builder` stage's `/app` copied
onto the `system` image and `tools/` mounted.
Never touch the running stack.
