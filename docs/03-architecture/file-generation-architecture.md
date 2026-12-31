# File Generation Architecture

`claw-file-generation-service` (port 4013) turns text into a finished file: a report, a workbook, a chart, a project
ZIP, a translated document. It never opens a file with a native program; that is the
[convert worker](../04-backend/service-guide-convert-worker.md). How both fit in a chat turn is in
[file-studio-architecture](file-studio-architecture.md). Routes, limits and columns are in the
[service guide](../04-backend/service-guide-filegen.md) and the [schema](../06-data/filegen-database-schema.md).

## Who does what

| Step                          | Owner                                                              |
| ----------------------------- | ------------------------------------------------------------------ |
| Understand the request        | routing-service, `turnIntent.file`                                 |
| Pick the lane, write the text | chat-service: the admin's `FILE_WRITER` models, or no model at all |
| Hold the daily slot           | The caller of `generate`, which passes `reservationId`             |
| Render, verify, store, settle | file-generation-service                                            |
| Scan and keep the bytes       | file-service                                                       |
| Tell the user                 | chat-service, from the finished job                                |

## One job

```mermaid
flowchart TD
    A[POST internal generate] --> B{format and kind fit?}
    B -->|no| X[400, nothing is made]
    B -->|yes| C[(file_generations, QUEUED)]
    C --> D[A worker claims the row with one conditional update]
    D --> E[Renderer of the kind]
    E --> F[Verify: right type, opens, not empty, fits the request]
    F --> G[file-service scans and stores]
    G --> H[COMPLETED, slot used]
    D & E & F & G -->|any failure| I[FAILED or TIMED_OUT, slot given back]
```

- **The table is the queue.** There is no message queue between accepting and rendering. A planned stop hands running
  jobs back; after a crash a sweep returns them to the queue, up to an admin limit of attempts.
- **`startedAt` marks the attempt.** A job that was timed out can never finish late; its stored bytes are removed.
- **Nothing falls back to TXT.** A format and kind that do not fit are refused.

## Kinds

| Kind          | Makes                                                        | From                                                |
| ------------- | ------------------------------------------------------------ | --------------------------------------------------- |
| `DOCUMENT`    | TXT, MD, PDF, DOCX, CSV, JSON, HTML, XLSX, PPTX, ZIP         | Markdown, CSV, JSON or plain text                   |
| `NICHE`       | ICS, VCF, SRT, VTT, IPYNB, TEX, EPUB, STL, ODT, RTF, and TXT | A small JSON plan, text, or an owned file           |
| `VISUAL`      | SVG, PNG, PDF                                                | A chart or diagram plan, or the CSV to draw         |
| `PROJECT`     | ZIP with a project's files                                   | A list of files written in rounds, or a ZIP to edit |
| `TRANSLATION` | DOCX, XLSX, PPTX, SRT, VTT, TXT, MD in another language      | Text or an owned file                               |

`KIND_FORMATS` in the service is the only list. A model writes the plan or the words, never the bytes of the file.

## Safety

- Text reaches the PDF compiler (Typst) only as escaped string literals, so code written in an answer is printed.
- CSV cells that look like formulas are neutralised; workbook cells are never formulas except a plain sum over the same sheet (ADR-108); ZIP paths are cleaned.
- A source file is read only after this service itself checks its owner.
- Half an answer is never saved: text cut inside a table, a code block or a JSON value fails with `CONTENT_TRUNCATED`.
- What a model wrote is also judged as an answer (not empty, not the request repeated). Exports are not.

## Tokens and slots

Rendering costs no tokens. Writing the text is charged by chat-service as any answer. A translation calls models through
chat-service's internal generate route: chat settles the credit and this service counts the token quota, never both twice.
An AI-written file uses a `FILE_GENERATION` slot, a layout of existing text a `FILE_TRANSFORM` slot, and an export of an
answer none ([ADR-110](../13-adr/adr-110-daily-ai-file-allowance.md),
[ADR-319](../13-adr/adr-319-files-made-without-ai-cost-no-tokens-and-have-a-daily-count.md)).

## Events

`file.generated` and `file_generation.failed` go to audit-service. Progress reaches the browser through the
service's event stream, polled from the job row.
