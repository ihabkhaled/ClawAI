# File studio architecture

How a sentence such as "make it pdf" becomes a checked file under the reply. What the user gets is in the
[product specification](../02-business-product/file-generation-spec.md). Decisions:
[ADR-317](../13-adr/adr-317-file-service-is-the-only-caller-of-an-isolated-conversion-worker.md) (isolated worker),
[ADR-318](../13-adr/adr-318-one-file-turn-in-chat-plans-all-file-work.md) (one file turn),
[ADR-319](../13-adr/adr-319-files-made-without-ai-cost-no-tokens-and-have-a-daily-count.md) (daily count),
[ADR-320](../13-adr/adr-320-platform-audio-and-video-are-handed-back-behind-an-admin-switch.md) (platform media),
[ADR-321](../13-adr/adr-321-sending-or-deleting-a-file-needs-the-users-own-confirmation.md) (confirmation).

**Status (2026-12-22): built, tested per service and on a throwaway stack of the real images with scripted models. Not deployed.**
The first release (the deployer and the new database values, [runbook](../11-runbooks/runbook-convert-worker.md#first-deploy)) is live; the
feature is not. What has not been proven is at the end.

## One turn

```mermaid
sequenceDiagram
    participant U as User
    participant C as chat-service
    participant R as routing-service
    participant F as file-service
    participant A as auth-service
    participant W as convert-worker
    U->>C: "merge these and make it pdf"
    C->>R: message.created + manifest (names and types)
    R->>C: message.routed + turnIntent.file
    C->>C: find the sources, plan the steps per format
    C->>F: POST internal/files/transform
    F->>F: owner check, scan every input
    F->>A: hold a FILE_TRANSFORM slot
    F->>W: job header (settings, limits) + bytes
    W->>F: result bytes, or a refusal code
    F->>F: scan, verify, store with its origin
    F->>A: use the slot, or give it back
    F->>C: one result per format
    C->>U: a reply written from the results
```

## Who owns what

| Part                                                                                  | Where                                                                             |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Shared words: actions, formats, operations, errors, loss notes, the capability matrix | `packages/shared-types/src/file`                                                  |
| Reading the request                                                                   | routing-service, [Turn intent classifier](../04-backend/service-guide-routing.md) |
| Deciding and replying                                                                 | chat-service, `modules/file-turn`                                                 |
| Owner checks, scan, storage, the call to the worker, search and delete                | file-service, `modules/file-transform` and `modules/file-manage`                  |
| Opening and converting existing bytes                                                 | convert-worker ([guide](../04-backend/service-guide-convert-worker.md))           |
| Making new files from text                                                            | file-generation-service ([architecture](file-generation-architecture.md))         |
| Audio and video from a platform link                                                  | live-service, `modules/platform-media`                                            |
| Sending to the user's email or Drive                                                  | workspace-service, `modules/delivery`                                             |
| Daily counts                                                                          | auth-service, `modules/quota`                                                     |
| Checking a finished file                                                              | `@claw/shared-output-verify`, used by both services that store files              |

## What chat can do with a file

| Asked for                                         | Goes to                              | Tokens      | Daily slot        |
| ------------------------------------------------- | ------------------------------------ | ----------- | ----------------- |
| Convert, trim, merge, zip, unlock, read a scan    | convert-worker                       | none        | `FILE_TRANSFORM`  |
| Change words or cells in an Office file           | convert-worker, after a model's plan | the plan    | `FILE_TRANSFORM`  |
| Lay out existing text as a document               | file-generation                      | none        | `FILE_TRANSFORM`  |
| Write a report, a chart, a project, a translation | file-generation                      | the writing | `FILE_GENERATION` |
| Get audio or video from a platform link           | live-service                         | the summary | none              |
| Find, delete or send a stored file                | file-service, workspace-service      | none        | none              |

"None" leaves out the one classifier call every turn makes.

One request can need several of these: "write a report from this and lock it" is written, laid out and then locked by the
worker. The steps are planned before anything is made, share one slot and leave no extra file. A step that nothing can do
is named and refused, never skipped.

## Trust boundaries

1. **The browser to chat.** Every surface goes through the same file turn. A file id always comes from the server's own
   records of that user, never from the model's answer: the model only names a handle (`ATT1`).
2. **chat to file-service.** A service token, the authenticated user id, and an owner check on every source.
3. **file-service to the worker.** The worker is treated as broken into already: it sees one job's bytes and settings,
   nothing else, and everything it returns is scanned and checked like an upload.
4. **Out of the platform.** Only to the user's own email or Drive, after their click, scanned again.

## Threats and what stops them

| Threat                                                 | Control                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| A crafted file attacks a decoder                       | No secret, database or internet in the worker; one process per job; read-only disk; hard limits |
| A decompression or pixel bomb                          | Pages, pixels, entries, length and size are checked before decoding, and capped while writing   |
| A file makes a program read another file or call a URL | Local files only, a list of allowed demuxers, no references out of the file, no network         |
| Words of the user or a model become a command          | Argument lists only, no shell; text never enters them                                           |
| Reading someone else's file by id                      | Owner check in file-service and again in file-generation-service; a foreign id is a plain 404   |
| A password leaks                                       | Masked before any model, passed beside the operation, never logged, stored or put in arguments  |
| A web page tells the model to send or delete files     | Two server steps; chat cannot confirm; there is no recipient field                              |
| Endless failing jobs, or a replay for a second file    | An hourly cap on failures; the slot key comes from server facts; a finished result is replayed  |
| A platform video loses its origin through a conversion | A result carries the strictest origin of its sources                                            |
| "Here is your file" with no file, or an empty one      | Both services verify before storing; the reply is written from stored results                   |

## What happens to file metadata

Pictures, video, sound and PDF outputs drop location, device and author metadata unless the request asks to keep it
(`metadata` operation, `keep`). An in-place edit of a Word, Excel or PowerPoint file is different: it leaves the parts
it did not touch as they were, so author details stay unless the request asks to remove them.

## When something fails

Every service answers with a `FileErrorCode` and, for a limit, the numbers. Chat turns the code into one sentence in the
user's language that says what can be done next. A slot held for a failed file is given back.

- **The worker is down**: conversions say so; uploads, downloads and written files keep working.
- **auth-service is down**: a permission that cannot be read is a refusal. When only the count fails, the work runs uncounted.
- **The scanner is down**: nothing is accepted, produced or sent.
- **No model answers**: a small fallback acts on short, plain requests only.
- **An older routing-service**: no file intent arrives, and the older archive and link steps work as before.

## Deploy order

The deployer recreates the convert worker first, alone, then file-service, then everything else. These orders matter:

- a new file-service must find its worker, and the two are rebuilt together (the worker marks a turned-away job `turnedAway`, which
  file-service reads);
- file-service goes before or with file-generation-service (orphan cleanup) and before live-service, whose new field an older
  file-service refuses;
- auth-service goes before or with its callers (the new daily count and the hourly cap on failures);
- nginx and chat-service go together, because the delivery confirm route has its own long timeout.

An older routing-service or chat-service beside newer ones only means that short file requests are read as before. The very first
release carries only the deployer and the new enum values, so that a rollback of the feature needs nobody.

## Not proven or not built

- The whole path on production, and with a real model. The stack answers with a scripted planner: 8 of 8 chat requests were right there,
  and 1,306 test messages in 43 languages and scripts made no false file.
- How well live models read requests in each language.
- Not in the stack: sending to Drive, image generation and platform links.
- Not built: Office to PDF with its layout, running a user's code, removing a picture's background, writing RAR.
