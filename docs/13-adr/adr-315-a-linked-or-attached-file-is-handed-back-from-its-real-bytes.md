# ADR-315: A linked or attached file is handed back from its real bytes

- Status: Accepted
- Date: 2026-12-22
- Extended by: [ADR-318](adr-318-one-file-turn-in-chat-plans-all-file-work.md) (same day): this step is now one lane of the file turn. It
  still runs by itself when routing sends no file intent. The labs that answer in the thread now run it too, except Repair
  and the judge; the image, PDF, audio and video limits below apply to this lane only. A laid-out document counts as `FILE_TRANSFORM`
  ([ADR-319](adr-319-files-made-without-ai-cost-no-tokens-and-have-a-daily-count.md)).

## Context

A user wrote a link to an image and "give me this image as png". The answer was a 168-byte TXT that
held the user's own message, titled with it, and it looked like success.

Four things combined:

1. The turn-intent model can only answer "make a file" for such a request. Nothing in the platform
   meant "fetch this and give it to me".
2. `png` is not a type the file writer knows, so chat-service dropped the named type and fell back to
   keyword detection, which silently answered `TXT`.
3. Nothing fetched the link. The research planner said it would, but it only reads page text. A
   writer model was asked for a TXT and wrote the request back.
4. Nothing checked the content, and file-generation-service also turned any unknown type into TXT.

## Decision

- **A chat step before any model writes a file** (`LinkFileTurnManager`). When a message is about a
  link or a file, a planner model ([rule 67](../../rules/67-turn-intent-is-semantic-keywords-are-only-the-fallback.md))
  answers `DELIVER` or `NONE` with the format. The reply is written from file-service's result, in
  the user's language, so a file is claimed only when it exists.
- **A few words are enough.** No word such as "file" or "convert" is needed. A short follow-up
  (`chat.linkFileFollowUpMaxChars`) is checked against the newest file, picture, generated document or
  link earlier in the chat, and the planner reads the last turns (`chat.linkFileContextTurns`). No type
  means the original; "smaller" means half the sides (`file.link.smallerScalePercent`). The reply says
  what was assumed. `ASK` returns one short question, and only text ending in a question mark is shown.
- **Fixed fallback when no planner answers**: deliver a message that is only a type ("png"), or a
  generation-routed request with no question mark, within `chat.linkFileFallbackMaxChars` and with at most
  `chat.linkFileFallbackMaxWords` (1) words besides the type, so "write a pdf about cats" stays a writing request.
  A type no writer can make (png) asked of a link or file in the same message is delivered whatever the word count.
- **file-service does the work** (`POST /api/v1/internal/files/deliver`): fetch through the pinned
  egress with a size cap and a timeout, take the type from the bytes, run the whole scan
  ([rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md)) before anything
  parses, then keep, convert the image, extract the text, or zip.
- **PDF, DOCX, HTML and XLSX from a source** are rendered by file-generation-service from the text
  read out of the source. No writer model runs, and it counts against the file allowance.
- **No type is ever swapped for TXT in silence.** A binary type the writer cannot make is refused. A
  text type without its own renderer (`py`, `sql`) or no named type goes to `.txt` and the reply
  says so. file-generation-service refuses an unknown type. A name that is also an everyday word (`bin`, `jar`,
  `tar`, `iso`, `ipa`, `dmg`) is read from prose as a type only when dotted or alone; the planner can still name it.
- **A file is never made of nothing or of the request.** Both services refuse blank content and an
  echo of the prompt (`isEmptyOrPromptEcho`); chat-service also refuses a reasoning-only reply and
  the writer's `NO_FILE_CONTENT: <reason>`.

- **Surfaces** ([rule 59](../../rules/59-chat-surfaces-are-one-pipeline.md)). Compare, in-thread Compare,
  Consensus and Escalation run the same step (`SurfaceFileTurnManager`) before their models. Handing back a file
  is not something to compare, so no model runs: the reply is stored in the thread, the send answers
  `fileAnswer: true` and the web app opens the thread. The seven labs and the judge do not run it.
- **The renderer gets structure, not raw text.** file-service builds the Markdown: CSV/TSV and workbooks become
  tables (cells by column, one per sheet), prose keeps its lines, code and data stay fenced, and Markdown marks in the
  user's words are escaped. PDF text is joined from the pages, so the library's "-- 1 of 1 --" lines never count as content.
- **A web page is read in a worker** stopped after `file.link.pageReadTimeoutMs`: article detection is superlinear in
  nesting depth, so a small page could hold the event loop for a minute. The answer is `PAGE_TOO_COMPLEX`.
- **Conversion is bounded while it is built**, never cut afterwards: columns (`file.link.maxTableColumns`, 200),
  cells (`file.link.maxTableCells` 50,000 for a workbook, `file.link.maxDocumentTableCells` 10,000 for a paged
  document) and characters (`file.link.maxRenderChars`, 500,000). Parsing stops at the limit, the reply says part was
  left out, and `TABLE_TOO_LARGE` when nothing fits. A huge table inside a Markdown file or web page is refused.
- **The page-reader limit holds**: a page that waits 30 s is refused (`BUSY`), never started over the limit.
- **The same permission as upload** (`FILES_USE`) is checked before anything is read; if it cannot be read, the step refuses.
- **Handing back costs no hidden credit.** Audio, video and archives are stored without transcription or extraction.
- **A safe text extension is trusted** (`.csv`, `.py`, `.yaml`...) when the server says plain text or nothing and the
  bytes are valid UTF-8.
- **No model call for emoji or punctuation alone**, told apart by having no letter or digit. Greetings and thanks
  in words still reach the planner: telling them apart would need a word list.

## Consequences

- One extra planner call on a message with a link, and on a short message in a chat that holds a
  file or link ("thanks" included).
- Images can be resized. PDFs and other files cannot be made smaller, and nothing converts to audio or
  video (mp3): both are refused plainly.
- Text conversions keep words and structure, not the original layout.
- Media platform links (YouTube, TikTok and the like), on any subdomain, stay with the media pipeline (ADR-271).
- A converted or resized image never exceeds `file.link.maxImageSidePx` (10000) on a side or
  `file.link.maxImageMegapixels` (40). An asked size is cut down to fit; a plain conversion over the limit is
  refused as too large. The decode holds the shared file-memory budget and stops after `file.link.imageTimeoutSeconds`.
  HEIC decoding has no time limit of its own.
- file-service logs no file names or storage paths: a delivered link's name can be a secret share token.
- Delivered files are listed in `metadata.deliveredFileIds` and shown under the reply.
- New settings: `file.link.maxDownloadMb`, `file.link.downloadTimeoutMs`, `chat.linkFileTimeoutMs`,
  `chat.linkFilePlannerMinOutputTokens`, `chat.linkFileFallbackMaxChars`,
  `chat.linkFileFollowUpMaxChars`, `chat.linkFileContextTurns`, `chat.linkFileContextTurnMaxChars`,
  `file.link.smallerScalePercent`, `chat.linkFileFallbackMaxWords`, `file.link.maxImageSidePx`,
  `file.link.maxImageMegapixels`, `file.link.imageTimeoutSeconds`, `file.link.pageReadTimeoutMs`,
  `chat.writerFormatTargetMaxWords`, `file.link.maxTableColumns`, `file.link.maxTableCells`,
  `file.link.maxDocumentTableCells`, `file.link.maxRenderChars`.
- A link over 8,192 characters is `URL_TOO_LONG`; a result over the 50 MB store limit is `OUTPUT_TOO_LARGE`.
- A chat that holds an archive still runs the step when the message brings its own link or file.
- With no planner, a picture or video generation turn is taken over only by a bare type.
- The writer refuses a binary type from the words alone only when it is the one type named, it closes the request, and
  at most `chat.writerFormatTargetMaxWords` (5) other words are there. Otherwise it is a subject ("a script that
  converts videos to mp3"), and the writer, which may still refuse, takes the turn.
- With no planner, a follow-up longer than a type and one word ("now as jpg") is not acted on.
- Whether a live model reads a sentence in a given language correctly is not proven by unit tests.
  It needs a live pass.
