# Research now runs on a voice-note-only turn (2026-12-16)

1. **What was wrong.** A turn with an empty text and one voice note, with a research mode chosen, ran no research.
   `ChatMessagesService.runResearchIfRequested` returned at once when the typed text was empty or only punctuation, so
   the model answered from memory (production thread `cmxpb9gga000p01p9cf9ruu1q`, SEARCH_EXTRACT on a manual
   model). The audio was transcribed and shown to the model, but the search never saw it.
2. **What changed.** With research on (any mode except NONE) and nothing typed, the research text is the delivered
   transcript of the turn's audio or video (`spokenResearchIntent`, `utilities/spoken-research-intent.utility.ts`),
   in any language. Typed text still wins and is never mixed with the transcript. Research off is unchanged.
3. **When it cannot run** (transcript still a placeholder, failed, empty, or file-service unreadable): the turn is not
   silent. The work log gets the existing `research_failed` step and the model is told the web step did not succeed
   (the `researchRequested` flag), so it says so instead of answering as if it had searched.
4. **Labs** (Consensus, Escalation, Repair, Decompose, Best-of-N, Cost-ensemble, Verify, Pipeline, Role-pack):
   `enrichForOrchestration` no longer searches an empty query. It returns a skipped transcript with the warning
   `research.noQuery`. The labs do not yet read the transcript themselves (open gap, below).
5. **No new number.** The transcript is cut with the two existing attachment-digest limits.
6. **Open gap.** Compare and the labs take their query from `content` directly; a voice-note-only lab turn is
   reported honestly but still not researched. One owner decision away from threading `fileIds` into the enricher.
7. **Tests.** `spoken-research-intent.utility.spec.ts`, `voice-note-research.spec.ts`,
   `research-enricher-empty-query.spec.ts`.
