# file-transform: the one way an existing file is converted or edited

> **Akinator is always on, no command needed: run the full pass on every change before calling it done ([rule 65](../../../../../rules/65-akinator-runs-on-every-change.md)).**

`POST internal/files/transform` (service token; chat-service plans the turn). This service is the only caller of
claw-convert-worker, which has no database, no secrets and no way out of its network.

One request: rights -> place (or wait for one) -> owner check of every id -> scan and format from the bytes -> per output format: daily
slot -> job -> scan, verify, store -> count the slot, or give it back.

- **Always 200** for a request that could be read: one result per asked format, files or a `FileErrorCode`. Another
  user's file answers like one that does not exist (`SOURCE_MISSING`).
- **Places.** `TransformSlotsManager`: so many at once in all and per user, the rest wait in order of arrival, then `BUSY`.
  Nothing of the user's is read, stored or counted before the place. Per process. A new wait anywhere in this path goes into
  `capabilities()` and into the sum in `docs/04-backend/service-guide-file.md`, which stays below chat's turn deadline.
- **Slots.** Output format N of a request holds `operationIndex + N` (`fileReservationKey`): the caller leaves that many
  numbers free. Counted only for a stored file. A repeated delivery gets the first answer again
  (`FileReplayRepository`, Redis); an answer that cannot be read is `BUSY`, never a second run. auth-service down at the
  reservation, and only that: the work runs uncounted (ADR-110); rights that cannot be read refuse. The rules are in
  `files/managers/file-slot.manager.ts`, shared with links and archives. `reservation.holdId` settles a slot the caller
  took before instead of taking one. A caller that hung up gives the slot back as `CANCELLED`, not as a failed file.
  `isTurnedAway` gives it back as `BUSY`: only when the worker was full or could not be connected to, or the scanner was away
  (`isScannerNeverReached`). The mark stays in this service. A `BUSY` without it, a timeout, a crash or a scanner that broke on
  the file is a failed file, or a user could fail for free.
- **A lost answer.** `GET .../finished?userId&userMessageId&operationIndex&regenerateCounter` answers the kept result of a
  counted slot, or null. Chat asks it when the slot says CONSUMED and the run that got the answer is gone.
- **Wait long enough.** `GET .../capabilities` gives `maxWaitMsPerFormat`; formats run one after another. The default 300 s
  header timeout of Node's `fetch` is shorter than a video job. A caller that hangs up cancels the job.
- **Never trust the worker.** Its answer is schema-checked by `sendJob`; `assertOutput` reopens every file here. A locked
  file, or one taken out of an archive, gets only the signature and size check.
- **What a source is** (`sourceFormat`, `FORMAT_BY_DETECTED_MIME`): read from the bytes. Every video and sound type the chat
  upload takes must map here, or the file is refused as `UNSUPPORTED_SOURCE` after it was accepted: AVI (`video/vnd.avi`),
  MPEG program and transport streams (`video/MP1S`, `MP2P`, `mpeg`, `mp2t` -> `MPG`), OGV (`video/ogg`), 3GP and 3G2
  (-> `MP4`) and raw AAC. They are sources only (`FileFormat.AVI`, `MPG`, `OGV`, `AAC`); nothing writes them. Raw HEVC
  (`video/hevc`) is accepted by the upload but not here: it has no timestamps. WMV and WMA are refused at the upload.
- **Origin** (`provenance`): the strictest among the sources an output names, or among all when it names none.
- **Two pdf.js versions live in this process.** `readyPdfReaders()` must run before the second one is first used, or
  every PDF upload fails until a restart (`two-pdf-readers.spec.ts`).
- **Names**: `outputNames`. The user's words, then the one source's name, then the engine's. Always cleaned.
- **Passwords** are in the request body and the job header only: never logged, stored, replayed or answered.
- **Not here:** unlocking or re-packing an uploaded archive (`ArchiveOperationService`, ADR-312) and links (ADR-315).

Settings: `file.transform.*` (`settings/`), plus every `convert.*`, `office-edit.*` and `output.verify.*` key, which this
service stores for the worker (`hostedSettingsRegistry`).

Tests: `file-transform.route.spec.ts` drives the real route against a clamd and a worker on sockets.
`file-transform.real-worker.spec.ts` does the same with the real engines and is skipped without one:

```bash
docker run -d --rm --name claw-convert-e2e -p 127.0.0.1:4099:4023 --tmpfs /tmp:size=512m --memory 2g <worker image>
CONVERT_E2E_WORKER_URL=http://127.0.0.1:4099 npx vitest run src/modules/file-transform
```
