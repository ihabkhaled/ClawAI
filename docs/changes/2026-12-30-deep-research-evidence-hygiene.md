# Deep research: copies, one engine one opinion, language outcomes, follow-up share

- A page several vendors of one engine return is scored once.
- A syndicated or lightly edited copy of a better source gets no citation number
  (`research.deepEvidence.copyOverlapPercent`, 80).
- The evidence says what happened per language; a failed search is never "nothing found".
- A share of the query cap is kept for the follow-up rounds
  (`research.deepGaps.heldBackSharePercent`, 10); the cap does not change.

Details: [service guide](../04-backend/service-guide-research.md).

Security follow-up: near copies are no longer removed by search score; they are marked as one origin.

## Follow-up 2 (2026-12-30): security review

The `Same origin as [n]` mark moved out of the untrusted excerpt into the typed field `sameOriginAs`, and that wording
is removed from web text. Pages that address a model are counted once among identical ones and numbered after every
other page, so they cannot fill the source slots. A chat-service older than this field ignores it.

## Follow-up 3 (2026-12-30): invisible characters

Zero-width, bidi and BOM characters could hide the origin wording or an instruction, and removing the wording could
rebuild it from a nested copy. Web text is now cleaned first, the wording becomes `[removed]`, and detection runs on the
strings that leave.

## Follow-up 4 (2026-12-30): one verdict

Text is folded with NFKC and loses default-ignorable characters; the page-notes prompt sends the same cleaned title and
text that were checked; ranking, origin marks and the writer's evidence use one predicate on raw and cleaned text.
