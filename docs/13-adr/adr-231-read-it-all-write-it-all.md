# ADR-231: Read it all, write it all

Status: Accepted (2026-11-28) · Owner order: "the harness itself must accept this huge context … if AI cannot handle
this huge context, let's assume it is a million and the model is 512 only, so split it, do multiple sends until AI can
analyze it completely based on model context max cap … and output even millions of characters."

## Context

The owner attached a 42,417-byte research brief (about 27,800 characters of Arabic). On a small-window model the
answer showed "Truncated — the file was larger than the model's window, so its opening and the parts most relevant
to your question were sent". Three limits caused it:

1. **Chat input.** A file larger than its share of the answering model's window was fitted by relevance (ADR-219):
   the opening plus the passages that matched the question. Everything else never reached any model.
2. **Chat output.** An answer cut by the model's output limit (`finish_reason` length) was stored as it was.
3. **Threads.** The topic box refused more than 10,000 characters in three services, and Express refused bodies over
   100 KB before validation; a long topic went whole into one planner prompt.

Many catalogued models have tiny windows (2,048 to 6,144 tokens locally), so this is common, not an edge case.

## Decision

1. **The window fit keeps the whole text aside.** `ContextAssemblyManager.fitFixedContext` records every file it had to
   cut as `AssembledContext.oversizedFiles` (id, name, whole text). Nothing else changes for files that fit.
2. **Read in parts** (`LongInputReaderManager`, before the answer call). Parts are sized to the answering model's own
   window and split on a paragraph, line or sentence boundary; at most 400 parts (evenly sampled above that, and the
   notes say so), 3 in parallel; each part is one metered `callProvider` call with only the instruction as context; a
   part that fails stays as a visible gap line. The work log shows "Reading all N parts of X" and "Read all N parts".
3. **Two ways to use the parts, decided by a model** (one judge call through the planner chain, any language, rule 67):
   - _notes_: a question, summary or analysis. Each part yields complete notes (headings, instructions and closing lines
     word for word); notes that still do not fit are merged again (at most 3 levels); the notes replace the file's text
     and the model answers as usual. Parts are half the window.
   - _each part_: translate, rewrite, convert, correct, copy every line. The request is carried out on every part and
     the results, joined in document order, ARE the answer, streamed as they complete in order. Parts are a quarter of
     the window (the result needs room), and a part cut by the output limit is continued until it ends (at most 6).
4. **Write it all.** `LongOutputManager` continues any answer cut by the output limit: the partial answer goes back as
   the model's turn with "continue exactly where you stopped", up to 20 times, joined into one stored answer that keeps
   streaming. A Stop ends it.
5. **Threads** accept topics up to 1,000,000 characters (threads-service, thread-generation-service, frontend; JSON
   body limits raised to 8 MB and 16 MB). thread-generation-service reads a topic longer than half the smallest window
   among its models in parts (one cheap metered call each, at most 400, 3 at once, checkpointed, a gap line on
   failure); later stages get the first 2,000 characters plus the notes. Step code `TOPIC_READING {done,total}`.

## Consequences

- Measured locally on the owner's file with `openai/gpt-3.5-turbo-0613` (4,095 tokens): a question read all 5 parts and
  listed all 16 sections including the last instruction; "translate the whole document" read 10 parts and returned
  20,513 characters ending with the file's real last line (before: 3,327 characters, cut).
- Cost grows with size: one call per part (and per continuation). Every call is metered at the usual chokepoint.
- A pasted text over 20,000 characters already becomes a `.txt` attachment (ADR-219), so it takes this path; a typed
  message is still capped at 100,000 characters.
- At first only normal chat did this; every other surface followed the same day (see the amendment below). The
  each-part answer stores no per-part citations; the judge reads only the request.

## Amendment 2026-11-28: every surface

Owner order: huge input must be read completely and long output written completely in every chat feature. This closes
the rule 59 gap above for Compare (page and in-thread), Consensus, Escalation and the seven labs.

### One reader, one continuer

`SurfaceLongIoManager` is the only new piece. It names the model and calls the existing
`LongInputReaderManager.readFor` (normal chat's `readAll` now goes through the same method) and
`LongOutputManager.completeWith` (normal chat's `complete` is a wrapper over it). Compare, Consensus and Escalation call
it directly. The labs get it through `ModeExecutionGatewayManager.run`.

- **Each model's own window.** The shared context is fitted to the smallest lane (Compare) or to the conservative 8k
  default (Consensus, Escalation, labs). Before a model answers, its files are fitted again to the window routing's
  catalog gives it (`fitContextToLane`, the same function the first fit uses). A bigger model gets a file whole when it
  fits; a smaller one gets it marked oversized and reads it in parts sized to itself. An unknown window keeps the shared
  fit. Memories, context packs and history keep the shared fit. A file that fits takes the old path: no extra call.
- **Each call says what it is** (`LongIoPolicy`). `FULL` (notes or each part, and continuation): Compare lanes, Consensus
  candidates, Escalation tiers, Best-of-N candidates, Cost-Ensemble tiers, the Verifier draft. `NOTES` (notes and
  continuation, no each-part judge): Repair, the Verifier's rewrite, Pipeline stages, Role Pack members, the Task
  Decomposer's planner, sub-tasks and merge (their instruction is not the user's request). `NONE` (unchanged): Compare
  judge, Verifier check, Cost-Ensemble classifier. A call without the field is `NONE`, and
  `orchestration-parity.spec.ts` fails a lab call that does not declare it.

### Cost

- Reading is per model: an L-lane Compare over a file that no lane can hold reads it L times, each with parts sized to
  its own window. Each part is one `callProvider` call on the surface's ledger context with workflow `long-input-read`.
- **Different models never share notes.** Lanes are compared (and Consensus measures their agreement); an answer written
  from another model's notes would measure that model. Notes are shared only between calls of the **same model** for the
  same request inside a lab run (Best-of-N or Cost-Ensemble asking one model several times, Pipeline stages,
  Decompose sub-tasks): 10-minute in-memory cache, 40 entries, per replica. A part-by-part (each-part) answer is never
  shared: it is the model's own answer.
- **Only whole notes are kept.** After a refused or failed part or merge, or a Stop, the key is forgotten and the next
  call reads the file again; an each-part verdict is kept only when a judge answered. (Before, a 402 or an outage left
  gap lines that later calls reused for 10 minutes.) When any part is missing, the notes' header says how many parts
  were read instead of telling the model it has the whole file.
- **Bounds.** A lane reads at most 400 parts per file and 3 at once. Models that read at once share 1,200 parts per run
  (at least 20 each): up to 3 lanes keep 400, 4 get 300, 6 get 200.
- Meter request ids stay under auth-service's 128-character limit (short per-lane keys such as `<group>:L0`; labs use a
  24-character digest). A continuation is its own paid call with the surface's workflow name and no pre-reserved hold.
- **Compare checks "fund every lane or none" before anything runs.** Lanes are fitted (no model call) and
  `reserveAllLanes` holds every lane before any provider is called. A lane that fits keeps that hold for its answer; a
  lane that must read gives it back first (next section). The 300 s lane clock starts after reading and times only the
  first answer.

### A lane that reads holds nothing while it reads

Only Compare takes holds before any model runs (`reserveCompareLane`, one per lane). Normal chat, Consensus, Escalation
and the labs reserve inside `callProvider`, after reading (a parity test fails if another surface starts reserving). The
first version of this amendment kept the Compare hold through the reading; review found three money faults in that:

- The hold was sized for the cut file, but the answer was sent the notes (up to two part-sizes per file), which can be
  longer. auth-service caps a charge at the hold, so the excess was never billed.
- Every hold was parked while the lanes read. On a low balance the part calls got 402, the parts were marked unread,
  and the user paid for an answer written from nothing.
- A long reading could outlive the hold (`PAYG_RESERVATION_TTL_MS`, 15 minutes); a late finalize is never billed.

So `releaseHoldsOfReadingLanes` hands back the hold of every lane with a file to read, all of them before any lane
starts. That lane's parts, answer and continuations each reserve at their own call, the answer from the context with the
notes in it. No hold taken up front survives a reading, so there is no reading time limit (an 8-minute one existed only
in the unshipped first version and is removed).

What this costs:

- For a reading lane the up-front reservation is only an affordability check: it does not count the part calls. If the
  balance no longer covers the answer after reading, that lane fails with the normal credit refusal and the other lanes
  keep their answers.
- If the balance runs out during the reading, the refused parts are gap lines, the header says how many parts were read,
  and the answer reserves for what it is sent, as in normal chat. The reading does not abort on the first refusal.

### Stop

`POST .../stream/:threadId/cancel` ends reading and continuation: no further part is asked and a model that has not
answered yet is not called (the lane, candidate or tier shows "Generation stopped at your request."; an Escalation chain
ends there). The work log does not claim a full read after a Stop. A Compare run now holds the thread's Stop key; orchestrated turns use
`MediaFinalStepManager.turnStop`, which stays true across later stages; normal chat holds the key while it reads.
Parts already in flight (at most 3 per lane) finish. A Compare lane's stream still listens to its own lane key, so a
Stop does not abort a lane answer already streaming (unchanged).

### Shown

`LONG_INPUT` and `LONG_OUTPUT` carry `params.model` on side-by-side surfaces and ride the lane's frame (`laneId`), so a
Compare lane card shows its own work log and the thread footer reads "Reading all 4 parts of x.txt · model". No new UI
string.

### Also changed

- **Consensus final answer.** The synthesizer (TD-044) sees only the first 2,000 characters of each candidate and writes
  at most 800 tokens. When a candidate was written part by part or continued past a cut, the best such candidate is the
  final answer instead of that merge; the synthesizer's agreement analysis is kept.
- Normal chat: the promised-search follow-up (ADR-227) keeps the reading notes (it used to re-fit and answer from the
  cut); a failed continuation keeps the text already written, still marked cut (it used to fail the turn); a later
  round's "shortened to fit your credit" flag reaches the stored answer.
- **Part calls carry only the instruction** (`readingContext`). Since the first version, a part call kept the turn's
  attachment count while its files were taken out, so every part prompt ended "1 attached file(s) could not be opened
  this turn… tell the user so plainly" (measured live: a part-by-part answer printed "the attached file could not be
  opened"). `@`-mentioned plugin tools, media tools, other chats' excerpts, research warnings, a save note and the
  lane's attachment plan came along too, once per part.

### Measured locally (2026-11-28, 52,895-character file)

- Compare, `openai/gpt-3.5-turbo-0613` (4,095 tokens) and `sao10k/l3-lunaris-8b` (8,192): notes mode read 10 and 4
  parts, part-by-part mode 20 and 8; both lanes quoted the closing code on the file's last line; narration arrived on
  each lane's frame with its model.
- Compare, `meta-llama/llama-3.1-8b-instruct`: an answer cut by the output limit was continued on its lane ("writing
  part 2") and ended `stop` at 88,470 characters.
- Best-of-N, the same 4,095-token model twice: two candidates, one reading (10 parts), the closing code in the answer.
- Stop during a Compare reading (101,100 characters): `cancelled:true`, each lane read only the 3 parts already in
  flight (of 9 and of 17), no lane answer call, both lanes "Generation stopped at your request."

### Still open

- The lab pages do not draw the work log (Compare lane cards and thread pages do).
- Graders (Compare judge, Verifier check, classifier) still see the fitted cut. The Consensus synthesizer is unchanged.
- Runtime V2 (coding agent) is not covered, and ADR-227's promise continuation is still normal chat only.
