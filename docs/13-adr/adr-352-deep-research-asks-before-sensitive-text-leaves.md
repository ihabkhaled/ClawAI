# ADR-352: Deep research asks before sensitive text leaves, and a voice start only fills the question

- Status: Proposed. Behind `research.deepJob.disclosureCheckEnabled`, default off (2026-12-31).
- Extends: [ADR-307](adr-307-deep-research-is-a-research-mode-and-a-paid-job.md),
  [ADR-216](adr-216-billed-media-reads-video-audio-and-screen-sync.md).

## Context

A research question goes to search engines, page readers and model providers. It can hold personal details, or a password
pasted by mistake, and nothing asked first. A research could not be started by voice.

## Decision

1. **A local pattern check only.** No model or provider is asked whether text is sensitive. It can miss things, and the
   screen says so.
2. **A password or key is never sent.** There is no consent for it; the person removes it.
3. **Other findings need consent bound to the exact text**: a keyed hash (from `ENCRYPTION_KEY`, own label) of the text,
   wording version and recipient kinds. A changed text is a new question.
4. **The record is written before anything else** (`research_disclosure_consents`, no copy of the text, no relation to the
   job). A failed write starts nothing and holds no money.
5. **Checked again before every slice.** A flagged job without a matching record ends `CONSENT_MISSING`, a failure, with
   nothing planned or searched.
6. **Voice uses the existing billed read** (`POST /files/transcribe-text`, scanned first, nothing stored). The warning
   comes before the microphone; the words only fill the question, which goes through the same check.
7. **One switch for both**, off by default. The page offers the microphone only when the server says the check is on.

## Not covered yet

- Chat, Compare and the labs have no consent step: with the switch on, a flagged question there is refused.
- No separate withdraw control (the column exists and is honoured), and no check of planner-generated queries, follow-up
  messages or attached files.
- The transcription price is not quoted as a figure before the recording: the warning says it is charged to credit.
- A report already being written is not stopped by the slice check.

## Consequences

Turning the switch on before chat has the step makes some chat research starts fail. A job queued before the switch was
turned on, with a flagged question, ends and is refunded by the existing failure settlement.
