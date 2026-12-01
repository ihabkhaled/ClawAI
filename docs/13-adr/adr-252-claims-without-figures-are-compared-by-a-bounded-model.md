# ADR-252: Claims without figures and sources in other languages are compared by a bounded model that code can only restrict

Status: Accepted (2026-12-01). Built and checked on the local stack; not deployed · Amends
[ADR-243](adr-243-research-validation-and-media.md) (validation) and uses the ledger of
[ADR-248](adr-248-research-bounds-are-enforced-where-the-run-happens.md).

## Context

ADR-243 assesses only sentences with a comparable figure and matches them by shared words, so a claim without a
number is never assessed and two sources in different languages are never compared. Both need to know that two
sentences mean the same thing, which code cannot decide across languages. A wrong "verified" or "contradicted" is the
worst possible outcome: it tells the answering model something is settled when it is not.

## Decision

1. **A model only names sentence pairs.** research-service sends numbered sentences from at most 6 independent
   sources (at most 32 sentences, 7,000 characters) and the model answers `{"pairs":[{"a":"S1","b":"S9",
"relation":"SAME"|"OPPOSITE"}]}`. A second call sees only the pairs, turned round and without sources, question or
   first answer, and must give the same single verdict, else the pair is dropped. The schema keeps ids and one enum
   word; anything else the model writes is discarded. At most 12 pairs, 2 calls, no retry, no second model.
2. **Code can only refuse a pair** (`claim-model-guards.utility.ts`): a source that talks to a model is never sent
   (injection patterns plus `CLAIM_MODEL_ADDRESSED_PATTERNS`, 13-language samples tested); sentences with hedge, plan
   or wish wording are never sent or kept; SAME needs the same numbers (named months as numbers), the same figure
   where both give one unit, attribution ("anglers say") on both sides or neither, and the same denial and bound
   wording; figures in two different units are refused; OPPOSITE on figures needs ADR-243's own figure rule. A quote
   must be in its source (`quoteAppearsIn`).
3. **Claims are built by code from verbatim sentences.** A pair that touches a figure claim adds that source to it;
   other pairs make new claims (at most 6), each from the sentence with the most partners. Only direct pairs are
   evidence: A=B and B=C never makes C evidence for A. A claim without a figure is listed only when a pair backs it;
   otherwise it stays unassessed.
4. **Status caps.** A claim any model match counts in is `assessedBy: MODEL`: never `VERIFIED` and never
   `CONTRADICTED` unless code alone already said so; `STRONGLY_SUPPORTED` needs three independent sources. Its
   explanation says a model compared it. A disagreement only a model saw adds one warning line with hosts and fixed
   text ("a model thinks ... may say opposite things ... not checked by code"). Edges carry `matchedBy`.
5. **Which model:** the new assistant-model role `RESEARCH_VALIDATION` (Smart Router, Assistant models, chosen from
   the catalog; routing-service refuses providers research cannot dial: only Gemini and Ollama Cloud). **Not seeded:
   the comparison is off until an admin chooses a model.** research-service dials it with the connector's own key
   (like Highlight's platform picks); no user wallet, no token quota, nothing new charged to a user.
6. **Bounds:** only runs admitted at depth 2 or more with 2 or more independent sources; the model must have its own
   published price (a stand-in rate is refused) and its worst-case two calls at most 30,000 micro-USD; 1,200 output
   tokens a call; 12 s for the whole step, never past 1 s before the 52 s run deadline, and not started with less than
   4 s left. A platform-wide daily limit (`claimCheckDailyCapMicroUsd`, default 1 USD, 0 = off, research budgets
   page).
7. **Cost is on the research cost ledger** (`research_cost_entries.modelCalls`, tokens, `modelCostMicroUsd`), also in
   `costMicroUsd`, so it counts in the plan's monthly research money budget. The worst case is held first under the
   platform's daily lock and the user's ledger lock (migration `20261201180000_research_claim_model`); no ledger row
   means no call. A call with no usage figures counts at its upper estimate; one that never left counts 0; hidden
   thinking counts as output. `closeRun` now adds to `costMicroUsd` instead of setting it.
8. **Fallback:** no model, no price, over a limit, no time, an unreadable reply or any error gives no pairs: the
   bundle is exactly code-only validation. The run never fails.
9. **Two code fixes found while measuring:** Wikipedia footnote links (`[\[9\]](url)`) stayed in sentences (lead
   sentences were too long to use, and quotes held addresses); and `hasBoundWording` matched inside words ("mais de"
   inside French "désormais des"). Both change code-only results too.

## Evidence (2026-12-01, real model, labelled invented events, `scripts/qa/research-claim-comparison/`)

Labels were written before the first run and never changed. `corpus.json` has 20 cases in 10 languages (en, ar, fr,
de, es, zh, ja, ru, pt, hi); `corpus-hard.json` has 8 held-out cases written after the first pass, never used to tune
a rule (numbers in words, former/current, first/second, swapped roles, part/whole, conditions, boilerplate).

| Model (runs)                          | Corpus   | Returned pairs correct | Recall | Claims with a wrong source |
| ------------------------------------- | -------- | ---------------------- | ------ | -------------------------- |
| gemini-3.1-flash-lite (3), final code | main     | 167/167                | 72%    | 0/93                       |
| gemini-3.1-flash-lite (3), final code | held-out | 44/44                  | 52%    | 0/36                       |
| gemini-3.1-flash-lite (3), first code | main     | 173/175                | 75%    | 1/97                       |
| gemini-3.1-flash-lite (3), first code | held-out | 45/45                  | 54%    | 0/35                       |
| gemini-2.5-flash-lite (1), first code | both     | 68/70                  | 65%    | 2/44                       |
| gemini-3.5-flash-lite (1), first code | both     | 42/42                  | 40%    | 0/26                       |

- No model claim was `VERIFIED` or `CONTRADICTED`; no pair came from a source that talked to a model (30 runs of the
  two injection cases or more).
- The two first-code errors of 3.1 paired "the council wants to turn it into flats" with "it was turned into flats";
  one of 2.5's paired an allegation with a statement of fact. Both gaps are now closed in code (the main-corpus
  numbers after that change are therefore not independent; the held-out ones are). 2.5's other error ("young
  sculptors" = "young painters") is a pure model error that code cannot catch.
- Latency of the step: median about 2 s, maximum 5.3 s. Cost: about 600 micro-USD a run on 3.1 flash-lite.
- **Live pages are much harder than the corpus.** Two real multilingual runs (Wikipedia and others) produced no
  confirmed pair: the sentences rarely state exactly the same fact, and the model's proposals ("a drama ... for 15
  years" = "became famous for building it"; sentences with different numbers) were refused. Expect low recall.

## Rejected

- **Letting the model write the claim or a status:** web text could then write into the answer.
- **One call:** the second, context-free look drops pairs the first one over-reached on.
- **VERIFIED from model matches:** one model's judgement across languages cannot be checked by code.
- **Seeding a model:** it would start spending platform money without anyone choosing to.
- **Transitive grouping:** one wrong link would spread to every source in the group.

## Consequences and limits

- Off by default; an admin turns it on by choosing the model. Deploy routing-service first (new enum value).
- Only the first dialable model of the role is used; its timeout and token fields are not used (fixed bounds apply).
- research-service caches the role for 60 s.
- The corpus is invented and small; precision on it is not a promise for every page. A wrong model pair can still read
  `PARTIALLY_SUPPORTED`, `STRONGLY_SUPPORTED` (3 sources) or `DISPUTED`, always labelled as a model comparison.
- Hedge and attribution word lists are not complete; they only ever remove pairs.
- Statuses are still shown only to the answering model, not in the UI.
