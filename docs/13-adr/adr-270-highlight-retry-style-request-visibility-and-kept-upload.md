# ADR-270: Highlight jobs can be retried, take a style request, and upload with the visibility the user chose

- Status: Accepted (2026-12-04). Built and tested on fakes, with the migration and the upload queries on a throwaway
  Postgres; no real job, no real YouTube upload, not deployed.
- Amends: [ADR-237](adr-237-highlight-studio.md) (point 7: automatic uploads are no longer always private),
  [ADR-254](adr-254-highlight-video-file-source.md) (decision 7: when the uploaded file is removed) and
  [ADR-260](adr-260-highlight-own-video-picker-and-creation-time-auto-upload.md) (auto-upload visibility).
- Rules: [rule 69](../../rules/69-security-pass-on-every-change.md), [rule 73](../../rules/73-every-byte-a-user-hands-us-is-scanned-before-use.md).

## Context

The owner asked (2026-12-04) for a retry button on unsuccessful jobs with the same criteria, for a choice of private,
unlisted or public automatic uploads, and for a free text field that tells the AI how to word titles, descriptions
and tags (for example native Egyptian Arabic, or English slang).

## Decision

1. **Retry is a draft, never a hidden create.** A job view says `retryable` (FAILED, CANCELLED, COMPLETED_PARTIAL;
   never one being deleted). `GET /highlights/jobs/:id/retry-draft` (owner only, the gate of creating, 20 a minute)
   returns the source kind, the watch URL of a link job, the kept file of an upload job, the settings, the models the
   user picked (not a replacement, ADR-255) and the publish choices of an auto-upload job (a disconnected channel
   comes back as none). It writes and charges nothing. The user checks the source again, sees a fresh price and
   confirms through the unchanged create route.
2. **A style request** is `settings.styleInstructions`: at most 500 characters, one line, stored in
   `highlight_jobs.style_instructions`. It is the user's own text, so it sits above the `STREAM_DATA` block, loses
   links, markup, data delimiters and angle brackets, and the system prompt limits it to the language, dialect, tone
   and style of the title, description and tags. The caption translation call, where one already happens, receives it
   as a `STYLE` line limited to dialect, tone and register of the target language. No new model call and no change to
   the estimate's call bounds. Every output sanitizer and length limit stays.
3. **The copy language check is skipped for a job with a style request.** The user may ask for another language or
   dialect than the output language, and free text cannot be matched to a language without keyword lists
   ([rule 67](../../rules/67-intent-is-semantic-never-keyword-lists.md)). A job with no style request is checked as
   before. A clip's stored `language` stays the job's output language.
4. **Automatic uploads use the job's visibility** (default PRIVATE; an unreadable value is PRIVATE). They can be
   changed before sending like any queued upload. The safety filters are unchanged: only clips that passed every check,
   at most 5 per job. Migration `20261204100000_highlight_retry_style` sets every earlier auto-upload job to PRIVATE,
   so a job created under the old promise never publishes.
5. **The uploaded file of an unsuccessful job is kept for a retry** for `failedUploadRetentionHours` after it ended
   (optional policy key, 0 to 72, absent = 24, never seeded), never past the policy's job retention. A new job of the
   same user may take it once: admission moves `source_upload_id` off the old job with a conditional update inside the
   create transaction. A running job now keeps the file until it ends, because it may still fail; a successful job's
   file is removed at the next sweep.
6. **Deleting still removes the file at once**: the delete route removes it (the production worker that purges a job
   has no upload port) and the account purge is unchanged.
7. **Caps.** A kept file counts toward the user's open-upload cap and the shared pool. A running job that already
   copied its file counts toward the pool only, so the user's room is what it was before.

## Not chosen

- A marker column to tell old auto-upload jobs from new ones: setting the old rows to PRIVATE says the same without a
  new column.
- Creating the retry on the server: it would price and charge without the user seeing the price.
- Keeping the language check by reading the request for language names: a keyword list.

## Consequences

- With a style request, a model that answers in the wrong language is no longer asked again.
- A user with a small cap (Free: one largest file) may be refused a new upload while a failed job's file is kept;
  deleting that job frees the room.
- Upload files of unsuccessful jobs now stay on disk for up to a day, and files of running jobs until they end.
- An older live-service refuses a policy version that names `failedUploadRetentionHours`.
- Deploy: the migration runs before the API and the worker (both from the same image). The frontend ships after live.
