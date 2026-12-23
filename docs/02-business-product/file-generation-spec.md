# File Studio: product specification

**Any file, from one short message.** A user can create, convert, edit, combine and send files inside the chat, without knowing a tool
or writing a long prompt. "word", "make it smaller", "صوت بس" with an attached file is a complete request.

**Status (2026-12-22): built, not deployed.** Creating files from words was live before; converting, editing, archives, scans, media,
links and delivery are in this change. What is proven and what is not is in the
[QA record](../qa-evidence/2026-12-22-file-studio.md). Public page: `/features/files-from-chat`, whose claims are tested against the code.

## What the user gets

One table decides what is supported, for every surface: the capability matrix in `packages/shared-types/src/file/matrix/`. This is a
reading of it; the matrix wins.

| The user has                        | Can get                                                                                         | Can also ask for                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Only an idea                        | PDF, Word, Excel, PowerPoint, CSV, HTML, Markdown, text, JSON, ZIP                              | A diagram or chart (PNG, SVG, PDF), a small website or code project (ZIP)        |
|                                     | EPUB, ODT, RTF, LaTeX, Jupyter notebook, calendar, contacts, subtitles, a simple 3D shape (STL) |                                                                                  |
| A table or data file                | CSV, TSV, Excel, ODS, JSON, YAML, XML, TOML, SQL, Parquet                                       | Filter, sort, remove duplicates, choose columns or sheets, merge, split          |
| A Word, Excel or PowerPoint file    | The same file, edited; Word to EPUB; text                                                       | Reorder or drop slides, translate the whole file with its layout                 |
| A PDF                               | PNG, JPG, text                                                                                  | Pages, order, split, merge, rotate, password, smaller size, fill a form          |
| A photo or a scan                   | Text, Word, searchable PDF, Excel or CSV from a table                                           | Several pages in one file; the cells to double-check are listed                  |
| A picture                           | PNG, JPG, WEBP, GIF, TIFF, BMP, ICO, PDF; SVG stays SVG                                         | Resize, crop, rotate, smaller size; pictures to a short video; text to a QR code |
| Audio, or the sound of a video      | MP3, WAV, M4A, OGG, OPUS, FLAC                                                                  | Cut, join, volume, speed, smaller size                                           |
| A short video                       | MP4, WEBM, MOV, MKV, GIF, PNG or JPG frames, its subtitles                                      | Cut, join, resize, crop, rotate, mute, speed, smaller size                       |
| Any files                           | ZIP, 7z, TAR, TAR.GZ                                                                            | A password (ZIP, 7z); open RAR and GZ too, take some files out                   |
| Two versions of a document or table | A list of what changed                                                                          |                                                                                  |
| A template and a table              | One document per row, in a ZIP                                                                  | Fill a PDF form                                                                  |
| A direct link to a file             | That file                                                                                       | Then any change above                                                            |
| A link to a video platform          | MP3, M4A or MP4, with a short summary                                                           | Only after the user confirms they have the right to it                           |

In the same way, the user can find, delete and send their files: email to their own address, or save to their own Google Drive.

## How it must behave

1. **Short is normal.** Attached, linked, earlier in the chat or in the user's files: the source is worked out, and one short question is
   asked only when two answers are equally likely. Follow-ups ("again, but in Arabic") work.
2. **No surprise files.** A question about a file is answered in words. Making a file that was not asked for is the worst error.
3. **Real or nothing.** Every result is opened and checked before it is offered. If it cannot be done, the answer says why, with the
   limit and the size, and names the nearest thing that can. Never a renamed file, never a text file instead.
4. **Loss is said.** When a conversion cannot keep something (styles, formulas, transparency), the card says what.
5. **Nothing leaves or disappears without a click.** Sending and deleting ask first. A platform link asks for the user's rights.
6. **Private by default.** Location and device data are removed from pictures and media unless the user asks to keep them. The original is
   never changed. The mark that a file came from a platform or was made by AI stays.
7. **Every chat mode.** In Compare, Consensus and the labs the file is made once, not once per model; the step is part of the one chat pipeline ([rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md)).

## Limits and price

- Media is short and small on purpose, because of the server's memory: 60 seconds, 25 MB and 720p for video, 5 minutes and 15 MB for
  audio, one at a time. Over a limit is refused with the number, never cut. Every limit is an admin setting, so it can grow without a release
  ([runbook](../11-runbooks/runbook-convert-worker.md#limits)).
- Work without AI costs no tokens and has a daily count per plan; files the AI writes have their own count and use tokens. The numbers and
  what each job counts as are in [plan allowances](../business/plan-allowances.md#files-made-without-ai-per-day-2026-12-22).

## Not in it, on purpose

- **Office to PDF (or to pictures) with the same layout.** It needs a program the server has no memory for. The product says no; it never
  makes a lookalike.
- Making RAR files (its licence does not allow it), running the user's code, removing a picture's background, Photoshop, CAD and 3D scenes.
- The same layout when a PDF is translated.

## How it is built

| Part                     | Does                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| routing-service          | A model reads the request, in any language, and fills in the file intent                                                        |
| chat-service `file-turn` | Finds the sources, asks the matrix, starts the job, writes the reply and the file card                                          |
| file-service             | Owns every stored file; scans, sends the bytes to the worker, checks and scans the result                                       |
| `claw-convert-worker`    | Opens and changes the user's files, with no secrets and no internet ([guide](../04-backend/service-guide-convert-worker.md))    |
| file-generation-service  | Writes new files and translated ones, through a queue that survives a restart ([guide](../04-backend/service-guide-filegen.md)) |
| live-service             | Fetches audio or video from a platform link                                                                                     |
| workspace-service        | Sends by email or to Google Drive after the click                                                                               |

The whole flow and the decisions behind it (ADR-317 to ADR-321): [file studio architecture](../03-architecture/file-studio-architecture.md).
Adding a format or an operation: [skill](../../skills/add-a-file-engine-or-format.md).

## Success

- Short requests understood in every UI language, measured on `tools/file-cases/`, with **files made by mistake** counted on their own.
- Share of file requests that end in a delivered file or a clear refusal, never in a broken file.
- Failed jobs that used a daily slot: zero.
