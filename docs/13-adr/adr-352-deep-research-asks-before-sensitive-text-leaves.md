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

## Every surface that can start a research (2026-12-31, second pass)

- One step in the shared send guard (`useDeepResearchSendGuard`) covers normal chat, the AUTO suggestion card, Compare,
  in-thread Compare and the nine labs; its warning is drawn inside the shared gate dialog, before the price box.
- Editing a Deep research question is refused by the server first; the warning then opens and the same words are saved
  again with consent.
- The send shapes of chat-service carry `disclosureConsent`; chat-service passes it, and the `focus` box, to
  research-service. research-service still decides: it compares the revision with the exact words.
- The word lists for health, money and confidential cover the 13 site languages.

## Withdrawing consent

`POST /research/deep/jobs/:id/consent/withdraw` (owner only) marks the records withdrawn. The button is on the job page
and on the chat card while the job is still researching. The next check fails, before a slice and again before the
hand-over to the report writer, and the job ends `CONSENT_MISSING` through the existing failure settlement. A withdrawal
counts even if the switch is turned off afterwards. Once the report is being written the answer is 409: the writing
cannot be called back.

## Not covered

- Planner-generated queries, follow-up messages, attached files and the recent-turn summary are not checked.
- A report already being written is not stopped.
- The suggestion card's question is an earlier message, so it offers Send or Edit, not Remove.
- The transcription price is not quoted as a figure before the recording: the warning says it is charged to credit.
- The check is a word and pattern list. It misses things and can flag an innocent word; the warning can be answered.

## Consequences

The switch stays off until a person has walked the step in a browser. A job queued before the switch was turned on, with
a flagged question, ends and is refunded by the existing failure settlement.
