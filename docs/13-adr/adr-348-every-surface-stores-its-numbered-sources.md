# ADR-348: Every surface stores its numbered sources with one helper

- Status: Accepted
- Date: 2026-12-30
- Asked by: the owner (rich answers, web stage 2: source number links in Compare and the lab cards)

## Context

An inline `[n]` links only through `metadata.citations`, the list numbered as the prompt numbered the sources. Only
normal chat wrote it. Compare and the lab surfaces stored `researchTranscript` (the sources panel) and no list, so
their `[n]` marks were plain text.

## Decision

1. A Compare or lab answer is stored with `surfaceResearchMetaPart(transcript)`: the transcript and its `citations`
   list together. No surface spreads `researchTranscript` alone; `orchestration-parity.spec.ts` fails if one does.
2. A source's number is its place in the transcript list, unless the source carries `number`. It does in two cases: a
   Deep research job (the job's own numbers, which may have gaps) and a follow-up search of a lane (numbered after
   what the model already had).
3. `linkableAnswer` rewrites `【n】` and `[2, 4]` to `[n]` on the stored answer and on the parts a lab card draws
   (candidates, stages, sub-tasks, members), judged by the same list.
4. A lab card passes the run's list to its parts, which were written from the same sources.

## Consequences

- No schema, route, setting or translation key changes. The list is bounded as normal chat's is (200 sources, 300
  character titles, 280 character snippets).
- Runs stored before this change keep plain `[n]`.
- As on normal chat, the stored list is also what a quoted answer carries forward and part of the addresses a later
  turn's model may open.
- The list of a run with follow-up searches holds every lane's added sources, so a mark a lane invented could land on
  another lane's source. Every entry is a page the run really read.
- Without research (`researchMode` NONE) a source a lane found by its own follow-up search is not stored, so its mark
  stays plain text, as before.

## Alternatives

- Build the list in the web from `researchTranscript`: the browser cannot know a Deep research job's numbers, and
  every other reader of `citations` (quoting, address provenance) would still miss them.
- One list per lane: the follow-up search writes into the run's shared transcript; splitting it changes the sources
  panel.
